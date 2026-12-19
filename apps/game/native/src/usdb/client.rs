use std::sync::Arc;
use std::time::Duration;

use reqwest::{cookie::Jar, Client, RequestBuilder};

use crate::error::AppError;
use crate::ultrastar::parser::parse_ultrastar_txt;
use crate::usdb::commands::{UsdbProgressSink, UsdbSyncProgressEvent};
use crate::usdb::models::{UsdbSearchEntry, UsdbSong, UsdbSongPreview};
use crate::usdb::parser;

const BASE_URL: &str = "https://usdb.animux.de";
const SONGS_PER_PAGE: u32 = 100;
// Amortize round trips on a cold sync without making concurrent requests to USDB.
const FULL_PAGE_SIZE: u32 = 500;
const MAX_SONG_ID: u32 = 100_000;
/// Progress-bar estimate; the real total is unknown until pagination finishes.
const ESTIMATED_CATALOG_SIZE: u32 = 27_000;

/// What USDB shows instead of the page when the session is gone.
const LOGGED_OUT_MARKER: &str = "You are not logged in";

/// Kept in memory only, to log in again when USDB ends the session.
struct Credentials {
    username: String,
    password: String,
}

/// Cheap to clone: the HTTP client, cookie jar and credentials are shared, so a session
/// renewed through one clone is renewed for all of them.
#[derive(Clone)]
pub struct UsdbClient {
    client: Client,
    cookie_jar: Arc<Jar>,
    logged_in: bool,
    credentials: Option<Arc<Credentials>>,
}

impl UsdbClient {
    pub fn new() -> Self {
        let cookie_jar = Arc::new(Jar::default());
        let client = Client::builder()
            .cookie_provider(cookie_jar.clone())
            .user_agent("TunePerfect/1.0")
            .timeout(Duration::from_secs(30))
            .build()
            .expect("Failed to create HTTP client");

        Self {
            client,
            cookie_jar,
            logged_in: false,
            credentials: None,
        }
    }

    pub async fn login(&mut self, username: &str, password: &str) -> Result<bool, AppError> {
        let success = self.submit_login(username, password).await?;
        self.logged_in = success;
        self.credentials = success.then(|| {
            Arc::new(Credentials {
                username: username.to_string(),
                password: password.to_string(),
            })
        });
        Ok(success)
    }

    /// Posts the login form; the session cookie lands in the shared jar.
    async fn submit_login(&self, username: &str, password: &str) -> Result<bool, AppError> {
        let url = format!("{}/", BASE_URL);
        let params = [("user", username), ("pass", password), ("login", "Login")];

        let response = self
            .client
            .post(&url)
            .form(&params)
            .send()
            .await
            .map_err(|e| AppError::UsdbError(format!("Login request failed: {}", e)))?;

        let body = response
            .text()
            .await
            .map_err(|e| AppError::UsdbError(format!("Failed to read login response: {}", e)))?;

        Ok(!body.contains("Login or Password invalid, please try again."))
    }

    /// Fetches a page that needs the session. USDB ends idle sessions on its own, so if the
    /// page says the session is gone, logs in again with the stored credentials and retries
    /// once. `request` builds the request anew for the retry.
    async fn session_page(
        &self,
        request: impl Fn() -> RequestBuilder,
        what: &str,
    ) -> Result<String, AppError> {
        let body = self.fetch_page(request(), what).await?;
        if !body.contains(LOGGED_OUT_MARKER) {
            return Ok(body);
        }

        let Some(credentials) = &self.credentials else {
            return Err(session_expired());
        };
        log::info!("USDB session expired, logging in again");
        if !self
            .submit_login(&credentials.username, &credentials.password)
            .await?
        {
            return Err(AppError::UsdbError(
                "USDB rejected the saved login, please log in again".to_string(),
            ));
        }

        let body = self.fetch_page(request(), what).await?;
        if body.contains(LOGGED_OUT_MARKER) {
            return Err(session_expired());
        }
        Ok(body)
    }

    async fn fetch_page(&self, request: RequestBuilder, what: &str) -> Result<String, AppError> {
        let response = request
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|e| AppError::UsdbError(format!("{} failed: {}", what, e)))?;
        response
            .text()
            .await
            .map_err(|e| AppError::UsdbError(format!("Failed to read {}: {}", what, e)))
    }

    pub async fn is_logged_in(&self) -> Result<bool, AppError> {
        if !self.logged_in {
            return Ok(false);
        }

        let url = format!("{}/?link=profil", BASE_URL);
        let response = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| AppError::UsdbError(format!("Profile check failed: {}", e)))?;

        let body = response
            .text()
            .await
            .map_err(|e| AppError::UsdbError(format!("Failed to read profile response: {}", e)))?;

        Ok(!body.contains(LOGGED_OUT_MARKER))
    }

    pub async fn logout(&mut self) -> Result<(), AppError> {
        let url = format!("{}/?link=logout", BASE_URL);
        let _ = self
            .client
            .post(&url)
            .send()
            .await
            .map_err(|e| AppError::UsdbError(format!("Logout request failed: {}", e)))?;

        self.logged_in = false;
        self.credentials = None;

        let cookie_jar = Arc::new(Jar::default());
        let client = Client::builder()
            .cookie_provider(cookie_jar.clone())
            .user_agent("TunePerfect/1.0")
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|e| AppError::UsdbError(format!("Failed to recreate client: {}", e)))?;

        self.client = client;
        self.cookie_jar = cookie_jar;

        Ok(())
    }

    /// Paginates through the full catalog in ascending ID order.
    pub async fn fetch_all_songs(
        &self,
        on_progress: &UsdbProgressSink,
    ) -> Result<Vec<UsdbSearchEntry>, AppError> {
        self.ensure_logged_in()?;

        let url = format!("{}/index.php?link=list", BASE_URL);
        let mut all_songs: Vec<UsdbSearchEntry> =
            Vec::with_capacity(ESTIMATED_CATALOG_SIZE as usize);
        let mut page = Some((0, FULL_PAGE_SIZE));

        while let Some((start, limit)) = page {
            let limit_str = limit.to_string();
            let start_str = start.to_string();

            let params = [
                ("order", "id"),
                ("ud", "asc"),
                ("limit", &limit_str),
                ("start", &start_str),
                ("details", "1"),
            ];

            let body = self
                .session_page(
                    || self.client.post(&url).form(&params),
                    &format!("catalog page at offset {}", start),
                )
                .await?;
            self.check_page_error(&body)?;

            let batch = parser::parse_song_list(&body);
            let batch_len = batch.len() as u32;
            page = next_catalog_page(start, limit, batch_len)?;
            if page.is_some_and(|(offset, _)| offset == start) {
                continue; // Retry the same offset with the standard limit.
            }
            if let (Some(last), Some(first)) = (all_songs.last(), batch.first()) {
                if first.song_id <= last.song_id {
                    return Err(AppError::UsdbError("USDB repeated a catalog page".into()));
                }
            }
            all_songs.extend(batch);

            let fetched = all_songs.len() as u32;
            on_progress(UsdbSyncProgressEvent {
                fetched,
                total: ESTIMATED_CATALOG_SIZE.max(fetched),
            });
        }

        Ok(all_songs)
    }

    /// Fetches songs changed since `last_mtime` (ordered by lastchange DESC, stops at watermark).
    pub async fn fetch_updated_songs(
        &self,
        on_progress: &UsdbProgressSink,
        last_mtime: i32,
        last_song_ids: &[u32],
    ) -> Result<Vec<UsdbSearchEntry>, AppError> {
        self.ensure_logged_in()?;

        let url = format!("{}/index.php?link=list", BASE_URL);
        let mut updated_songs = Vec::new();

        for start in (0..MAX_SONG_ID).step_by(SONGS_PER_PAGE as usize) {
            let limit_str = SONGS_PER_PAGE.to_string();
            let start_str = start.to_string();

            let params = [
                ("order", "lastchange"),
                ("ud", "desc"),
                ("limit", &limit_str),
                ("start", &start_str),
                ("details", "1"),
            ];

            let body = self
                .session_page(
                    || self.client.post(&url).form(&params),
                    &format!("incremental catalog page at offset {}", start),
                )
                .await?;
            self.check_page_error(&body)?;

            let batch = parser::parse_song_list(&body);
            let batch_len = batch.len();

            let mut reached_watermark = false;
            for song in &batch {
                if song.usdb_mtime > last_mtime
                    || (song.usdb_mtime >= last_mtime && !last_song_ids.contains(&song.song_id))
                {
                    updated_songs.push(song.clone());
                } else {
                    reached_watermark = true;
                }
            }

            log::info!(
                "Incremental fetch: offset={}, got={}, new={}",
                start,
                batch_len,
                updated_songs.len()
            );

            // Total unknown for incremental syncs, so keep the bar full.
            let fetched = updated_songs.len() as u32;
            on_progress(UsdbSyncProgressEvent {
                fetched,
                total: fetched.max(1),
            });

            if reached_watermark || batch_len < SONGS_PER_PAGE as usize {
                break;
            }
        }

        Ok(updated_songs)
    }

    /// Fetches the song txt and extracts YouTube ID, BPM, etc. for the search UI preview.
    pub async fn get_song_preview(&self, song_id: u32) -> Result<UsdbSongPreview, AppError> {
        self.ensure_logged_in()?;

        let txt_content = self.get_song_txt(song_id).await?;

        let mut youtube_id: Option<String> = None;
        let mut video_url: Option<String> = None;
        let mut bpm: Option<f64> = None;
        let mut gap: Option<f64> = None;
        let mut artist = String::new();
        let mut title = String::new();
        let mut genre = String::new();
        let mut year: Option<u16> = None;
        let mut language = String::new();
        let mut creator = String::new();
        let mut edition = String::new();

        for line in txt_content.lines() {
            let line = line.trim();
            if !line.starts_with('#') {
                break;
            }
            if let Some((key, value)) = line[1..].split_once(':') {
                let key = key.trim().to_lowercase();
                let value = value.trim();
                match key.as_str() {
                    "video" => {
                        let (yt_id, yt_url) = extract_youtube_from_video_tag(value);
                        youtube_id = yt_id;
                        video_url = yt_url;
                    }
                    "bpm" => bpm = value.replace(",", ".").parse().ok(),
                    "gap" => gap = value.replace(",", ".").parse().ok(),
                    "artist" => artist = value.to_string(),
                    "title" => title = value.to_string(),
                    "genre" => genre = value.to_string(),
                    "year" => year = value.parse().ok(),
                    "language" => language = value.to_string(),
                    "author" | "creator" => creator = value.to_string(),
                    "edition" => edition = value.to_string(),
                    _ => {}
                }
            }
        }

        let cover_url = format!("{}/data/cover/{}.jpg", BASE_URL, song_id);

        let song = UsdbSearchEntry {
            song_id,
            artist,
            title,
            genre,
            year,
            language,
            creator,
            edition,
            golden_notes: false,
            rating: 0.0,
            views: 0,
            cover_url: Some(cover_url),
            sample_url: None,
            usdb_mtime: 0,
        };

        Ok(UsdbSongPreview {
            song,
            youtube_id,
            video_url,
            bpm,
            gap,
        })
    }

    /// Fetches and fully parses a USDB song (notes, voices, etc.) for gameplay.
    pub async fn get_song(&self, song_id: u32) -> Result<UsdbSong, AppError> {
        self.ensure_logged_in()?;

        let txt_content = self.get_song_txt(song_id).await?;

        let mut audio_youtube_id: Option<String> = None;
        let mut video_youtube_id: Option<String> = None;
        for line in txt_content.lines() {
            let line = line.trim();
            if !line.starts_with('#') {
                break;
            }
            if let Some((key, value)) = line[1..].split_once(':') {
                let key = key.trim().to_lowercase();
                if key == "video" {
                    let (a_id, v_id) = extract_audio_video_ids(value.trim());
                    audio_youtube_id = a_id;
                    video_youtube_id = v_id;
                    break;
                }
            }
        }

        let mut song = parse_ultrastar_txt(&txt_content).or_else(|e| {
            log::warn!("Standard parsing failed, trying relaxed parse: {}", e);
            parse_ultrastar_txt_relaxed(&txt_content)
        })?;

        song.audio = None;
        song.video = None;
        song.cover = None;
        song.background = None;
        song.instrumental = None;

        let cover_url = format!("{}/data/cover/{}.jpg", BASE_URL, song_id);

        Ok(UsdbSong {
            song_id,
            song,
            audio_youtube_id,
            video_youtube_id,
            cover_url: Some(cover_url),
        })
    }

    pub async fn get_song_txt(&self, song_id: u32) -> Result<String, AppError> {
        self.ensure_logged_in()?;

        let url = format!("{}/index.php?link=gettxt&id={}", BASE_URL, song_id);

        let body = self
            .session_page(
                || {
                    self.client
                        .post(&url)
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .body("wd=1")
                },
                "song txt",
            )
            .await?;
        self.check_page_error(&body)?;

        parser::parse_song_txt(&body)
            .ok_or_else(|| AppError::UsdbError("Could not find song txt in response".to_string()))
    }

    fn ensure_logged_in(&self) -> Result<(), AppError> {
        if !self.logged_in {
            return Err(AppError::UsdbError("Not logged in to USDB".to_string()));
        }
        Ok(())
    }

    fn check_page_error(&self, body: &str) -> Result<(), AppError> {
        if body.contains("Datensatz nicht gefunden") {
            return Err(AppError::UsdbError("Song not found".to_string()));
        }
        Ok(())
    }
}

/// A short first page is not evidence that the whole catalog fits on it. If USDB
/// clamps the requested size, use the actual row count as both offset and limit.
fn next_catalog_page(start: u32, limit: u32, rows: u32) -> Result<Option<(u32, u32)>, AppError> {
    if start == 0 && rows < SONGS_PER_PAGE && limit == FULL_PAGE_SIZE {
        return Ok(Some((0, SONGS_PER_PAGE)));
    }
    // Fail closed rather than cache a tiny default page or request thousands of pages.
    if (start == 0 && rows < SONGS_PER_PAGE) || rows > limit || start + rows > MAX_SONG_ID {
        return Err(AppError::UsdbError(
            "Unexpected USDB catalog page size".into(),
        ));
    }
    Ok((start == 0 || rows == limit).then_some((start + rows, rows)))
}

#[cfg(test)]
mod catalog_tests {
    use super::*;

    #[test]
    fn full_sync_follows_actual_offsets_with_and_without_a_server_cap() {
        for (cap, expected_requests) in [(500, 55), (100, 271), (250, 109)] {
            let mut page = Some((0, FULL_PAGE_SIZE));
            let mut fetched = 0;
            let mut requests = 0;
            while let Some((start, limit)) = page {
                assert_eq!(start, fetched);
                let rows = limit.min(cap).min(27_000 - start);
                page = next_catalog_page(start, limit, rows).unwrap();
                fetched += rows;
                requests += 1;
            }
            assert_eq!(fetched, 27_000);
            assert_eq!(requests, expected_requests);
        }
    }

    #[test]
    fn unsupported_limit_falls_back_once_and_never_accepts_an_empty_catalog() {
        for rows in [0, 10, 50] {
            assert_eq!(
                next_catalog_page(0, FULL_PAGE_SIZE, rows).unwrap(),
                Some((0, 100))
            );
        }
        assert!(next_catalog_page(0, 100, 0).is_err());
        assert_eq!(next_catalog_page(500, FULL_PAGE_SIZE, 37).unwrap(), None);
        assert!(next_catalog_page(MAX_SONG_ID, 100, 1).is_err());
    }
}

fn session_expired() -> AppError {
    AppError::UsdbError("Session expired, please log in again".to_string())
}

fn extract_youtube_from_video_tag(value: &str) -> (Option<String>, Option<String>) {
    let mut youtube_id: Option<String> = None;
    let mut video_url: Option<String> = None;

    let meta = parser::parse_video_meta_tag(value);

    // Prefer a= (audio) over v= (video) since notes/GAP are timed to the audio source
    if let Some(a_resource) = meta.get("a") {
        youtube_id = parser::video_resource_to_youtube_id(a_resource);
    }
    if youtube_id.is_none() {
        if let Some(v_resource) = meta.get("v") {
            youtube_id = parser::video_resource_to_youtube_id(v_resource);
        }
    }
    if youtube_id.is_none() && !value.contains('=') {
        youtube_id = parser::video_resource_to_youtube_id(value);
    }

    if let Some(ref yt_id) = youtube_id {
        video_url = Some(format!("https://www.youtube.com/watch?v={}", yt_id));
    }

    (youtube_id, video_url)
}

fn extract_audio_video_ids(value: &str) -> (Option<String>, Option<String>) {
    let meta = parser::parse_video_meta_tag(value);

    let audio_id = meta
        .get("a")
        .and_then(|r| parser::video_resource_to_youtube_id(r));
    let video_id = meta
        .get("v")
        .and_then(|r| parser::video_resource_to_youtube_id(r));

    // If the tag isn't key=value format, treat it as a single resource (used for both)
    if audio_id.is_none() && video_id.is_none() && !value.contains('=') {
        let id = parser::video_resource_to_youtube_id(value);
        return (id.clone(), id);
    }

    (audio_id, video_id)
}

/// Injects a dummy #AUDIO tag so the parser doesn't reject songs without audio/video.
fn parse_ultrastar_txt_relaxed(content: &str) -> Result<crate::ultrastar::song::Song, AppError> {
    let mut modified_content = String::new();
    let mut has_audio = false;
    let mut has_video = false;

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.to_lowercase().starts_with("#mp3:")
            || trimmed.to_lowercase().starts_with("#audio:")
        {
            has_audio = true;
        }
        if trimmed.to_lowercase().starts_with("#video:") {
            has_video = true;
        }
        modified_content.push_str(line);
        modified_content.push('\n');
    }

    if !has_audio && !has_video {
        modified_content = format!("#AUDIO:dummy.mp3\n{}", modified_content);
    }

    parse_ultrastar_txt(&modified_content)
}
