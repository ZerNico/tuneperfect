use chardetng::{EncodingDetector, Iso2022JpDetection, Utf8Detection};
use semver::Version;
use std::fs;
use unicode_normalization::UnicodeNormalization;

use crate::{
    error::AppError,
    ultrastar::{
        filesystem::FileEntry,
        meta::get_replay_gain,
        song::{LocalSong, Note, NoteType, Phrase, Song, Voice},
    },
};

fn tag_to_note_type(tag: &str) -> NoteType {
    match tag {
        ":" => NoteType::Normal,
        "*" => NoteType::Golden,
        "F" => NoteType::Freestyle,
        "R" => NoteType::Rap,
        "G" => NoteType::RapGolden,
        _ => NoteType::Freestyle,
    }
}

fn parse_us_int(value: &str, property: &str) -> Result<i32, AppError> {
    value.replace(",", ".").parse::<i32>().map_err(|_| {
        AppError::UltrastarError(format!("{property} isn't a whole number: '{value}'"))
    })
}

// A chart's numbers can each fit in i32 but overflow when converted to absolute beats or MIDI.
fn checked_add(value: i32, offset: i32, field: &str) -> Result<i32, AppError> {
    value
        .checked_add(offset)
        .ok_or_else(|| AppError::UltrastarError(format!("{field} out of range")))
}

fn phrase_end(note: &Note) -> Result<i32, AppError> {
    let end = checked_add(note.start_beat, note.length, "note end")?;
    checked_add(end, 1, "phrase end")
}

fn parse_us_float(value: &str, property: &str) -> Result<f64, AppError> {
    // Rust also reads "nan" and "inf", which no time or tempo can be.
    let parsed = value.replace(',', ".").parse::<f64>().ok();
    parsed
        .filter(|number| number.is_finite())
        .ok_or_else(|| AppError::UltrastarError(format!("{property} isn't a number: '{value}'")))
}

fn parse_us_bool(value: &str) -> bool {
    matches!(value.to_lowercase().as_str(), "yes" | "true" | "1")
}

/// `1`, `1.1` and `v1.1.0` all occur in the wild; the format itself only counts full versions.
fn parse_version(value: &str) -> Option<Version> {
    let value = value.trim().trim_start_matches(['v', 'V']);
    let missing = 2usize.saturating_sub(value.matches('.').count());
    Version::parse(&format!("{value}{}", ".0".repeat(missing))).ok()
}

/// The value of a tag the song can be sung without: an empty one counts as not given, and one that
/// can't be read is left out instead of costing the player the whole song.
fn optional<T>(
    value: &str,
    property: &str,
    parse: impl FnOnce(&str, &str) -> Result<T, AppError>,
) -> Option<T> {
    if value.is_empty() {
        return None;
    }
    parse(value, property)
        .inspect_err(|error| log::warn!("Ignoring song tag: {error}"))
        .ok()
}

fn parse_comma_separated_values(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn parse_multi_value_field(value: &str, supports_multi_value: bool) -> Option<Vec<String>> {
    if value.is_empty() {
        return None;
    }

    if supports_multi_value {
        let values = parse_comma_separated_values(value);
        if values.is_empty() {
            None
        } else {
            Some(values)
        }
    } else {
        Some(vec![value.to_string()])
    }
}

fn parse_time_value(value: &str, property: &str, uses_milliseconds: bool) -> Result<f64, AppError> {
    let parsed = parse_us_float(value, property)?;
    // Convert seconds to milliseconds for versions < 2.0.0
    Ok(if uses_milliseconds {
        parsed
    } else {
        parsed * 1000.0
    })
}

/// Splits a note line (`: 0 4 3 text`) into its tag, start, length, pitch and text. Lines with single spaces are
/// read as always (so songs keep their hash); other whitespace between the numbers, such as tabs, is accepted too.
/// The text is everything after the one separator following the pitch, leading spaces included (they're part of
/// the syllable). `None` without all five parts.
fn split_note_line(line: &str) -> Option<[&str; 5]> {
    let parts: Vec<&str> = line.splitn(5, ' ').collect();
    if parts.len() >= 5 && parts[1..4].iter().all(|part| part.parse::<i32>().is_ok()) {
        return Some([parts[0], parts[1], parts[2], parts[3], parts[4]]);
    }

    let tag_len = line.chars().next()?.len_utf8();
    let (tag, mut rest) = line.split_at(tag_len);
    let mut numbers = [""; 3];
    for number in numbers.iter_mut() {
        rest = rest.trim_start_matches([' ', '\t']);
        let end = rest.find([' ', '\t']).unwrap_or(rest.len());
        if end == 0 {
            return None;
        }
        (*number, rest) = rest.split_at(end);
    }
    // The separator before the text.
    let separator = rest.chars().next().filter(|c| *c == ' ' || *c == '\t')?;
    let text = &rest[separator.len_utf8()..];
    Some([tag, numbers[0], numbers[1], numbers[2], text])
}

pub fn parse_ultrastar_txt(content: &str) -> Result<Song, AppError> {
    let content = content.strip_prefix('\u{FEFF}').unwrap_or(content);

    let mut song = Song {
        title: String::new(),
        artist: String::new(),
        bpm: 0.0,
        gap: 0.0,
        video_gap: 0.0,
        start: None,
        end: None,
        hash: String::new(),
        album: None,
        language: None,
        edition: None,
        genre: None,
        year: None,
        creator: None,
        relative: Some(false),
        audio: None,
        instrumental: None,
        cover: None,
        video: None,
        background: None,
        p1: None,
        p2: None,
        preview_start: None,
        version: None,
        tags: None,
        medley_start_beat: None,
        medley_end_beat: None,
        medley_start: None,
        medley_end: None,
        voices: Vec::new(),
    };

    let mut notes: Vec<Note> = Vec::new();
    let mut phrases: Vec<Phrase> = Vec::new();
    let mut voices: Vec<Voice> = Vec::new();
    let mut md5_context = md5::Context::new();
    // `#RELATIVE:YES`: beats count from the start of the current line, which each line break moves on. The rest of
    // the game only knows absolute beats, so they're added up here (per voice).
    let mut line_offset: i32 = 0;

    // First pass: the version decides how the other tags are read, wherever it stands.
    let version = content
        .lines()
        .filter_map(|line| line.trim().strip_prefix('#')?.split_once(':'))
        .find(|(property, _)| property.trim().eq_ignore_ascii_case("version"))
        .and_then(|(_, value)| parse_version(value))
        .unwrap_or(Version::new(1, 0, 0));
    song.version = Some(version.to_string());
    let supports_multi_value = version >= Version::new(1, 1, 0);
    let uses_milliseconds = version >= Version::new(2, 0, 0);
    let parse_time =
        |value: &str, property: &str| parse_time_value(value, property, uses_milliseconds);

    for line in content.lines() {
        let line = line.trim_start();
        if line.is_empty() {
            continue;
        }

        if line.starts_with('#') {
            let line = line.trim();
            if let Some((property, value)) = line[1..].split_once(':') {
                let property = property.trim().to_lowercase();
                let value = value.trim();

                match property.as_str() {
                    "title" => song.title = value.to_string(),
                    "artist" => song.artist = value.to_string(),
                    "language" => {
                        song.language = parse_multi_value_field(value, supports_multi_value)
                    }
                    "edition" => {
                        song.edition = parse_multi_value_field(value, supports_multi_value)
                    }
                    "genre" => song.genre = parse_multi_value_field(value, supports_multi_value),
                    "year" => song.year = optional(value, &property, parse_us_int),
                    "bpm" => song.bpm = parse_us_float(value, &property)?,
                    // Unlike the other times, a wrong gap would leave every note out of step.
                    "gap" if value.is_empty() => song.gap = 0.0,
                    "gap" => song.gap = parse_us_float(value, &property)?,
                    "start" => song.start = optional(value, &property, parse_time),
                    "end" => {
                        song.end =
                            optional(value, &property, parse_us_float).map(|end| end.round() as i32)
                    }
                    "mp3" | "audio" => song.audio = Some(value.to_string()),
                    "instrumental" => song.instrumental = Some(value.to_string()),
                    "cover" => song.cover = Some(value.to_string()),
                    "video" => song.video = Some(value.to_string()),
                    "background" => song.background = Some(value.to_string()),
                    "relative" => song.relative = Some(parse_us_bool(value)),
                    "videogap" => {
                        song.video_gap = optional(value, &property, parse_time).unwrap_or(0.0)
                    }
                    "author" | "creator" => {
                        song.creator = parse_multi_value_field(value, supports_multi_value)
                    }
                    "duetsingerp1" | "p1" => song.p1 = Some(value.to_string()),
                    "duetsingerp2" | "p2" => song.p2 = Some(value.to_string()),
                    "preview" | "previewstart" => {
                        song.preview_start = optional(value, &property, parse_time)
                    }
                    "tags" => song.tags = parse_multi_value_field(value, supports_multi_value),
                    "medleystartbeat" => {
                        song.medley_start_beat = optional(value, &property, parse_us_int)
                    }
                    "medleyendbeat" => {
                        song.medley_end_beat = optional(value, &property, parse_us_int)
                    }
                    "medleystart" => song.medley_start = optional(value, &property, parse_time),
                    "medleyend" => song.medley_end = optional(value, &property, parse_time),
                    _ => (),
                }
            }
        } else if [":", "*", "F", "R", "G"]
            .contains(&line.chars().next().unwrap_or(' ').to_string().as_str())
        {
            // Parse note
            if let Some(parts) = split_note_line(line) {
                let tag = parts[0];
                let relative_offset = if song.relative == Some(true) {
                    line_offset
                } else {
                    0
                };
                let start_beat = checked_add(
                    parse_us_int(parts[1], "start_beat")?,
                    relative_offset,
                    "start beat",
                )?;
                let length = parse_us_int(parts[2], "length")?;
                let txt_pitch = parse_us_int(parts[3], "txt_pitch")?;
                let text = parts[4].to_string();

                let note = Note {
                    note_type: tag_to_note_type(tag),
                    start_beat,
                    length,
                    txt_pitch,
                    midi_note: checked_add(txt_pitch, 60, "MIDI pitch")?,
                    text,
                };

                notes.push(note);
                md5_context.consume(format!("{} {} {} {}", tag, parts[1], parts[2], parts[3]));
            }
        } else if let Some(line_break) = line.strip_prefix('-') {
            let mut values = line_break.split_whitespace();
            if let Some(disappear_beat_str) = values.next() {
                let mut disappear_beat = parse_us_int(disappear_beat_str, "disappear_beat")?;
                if song.relative == Some(true) {
                    // `- disappear [next line start]`, both counted from the current line's start.
                    let next_start = match values.next() {
                        Some(value) => parse_us_int(value, "line_start")?,
                        None => disappear_beat,
                    };
                    disappear_beat = checked_add(disappear_beat, line_offset, "disappear beat")?;
                    line_offset = checked_add(line_offset, next_start, "line start")?;
                }
                let phrase = Phrase {
                    disappear_beat,
                    notes: std::mem::take(&mut notes),
                };
                phrases.push(phrase);
                md5_context.consume(line);
            }
        } else if line.starts_with('P') {
            // Player change
            if !phrases.is_empty() || !notes.is_empty() {
                if !notes.is_empty() {
                    let last_note = notes.last().unwrap();
                    let phrase = Phrase {
                        disappear_beat: phrase_end(last_note)?,
                        notes: std::mem::take(&mut notes),
                    };
                    phrases.push(phrase);
                }
                let voice = Voice {
                    phrases: std::mem::take(&mut phrases),
                };
                voices.push(voice);
            }
            line_offset = 0;
            md5_context.consume(b"P");
        } else if line.starts_with('E') {
            // End
            if !notes.is_empty() {
                let last_note = notes.last().unwrap();
                let phrase = Phrase {
                    disappear_beat: phrase_end(last_note)?,
                    notes: std::mem::take(&mut notes),
                };
                phrases.push(phrase);
            }
            if !phrases.is_empty() {
                let voice = Voice {
                    phrases: std::mem::take(&mut phrases),
                };
                voices.push(voice);
            }
            md5_context.consume(song.title.as_bytes());
            md5_context.consume(song.artist.as_bytes());

            song.hash = format!("{:x}", md5_context.finalize());
            song.voices = voices;
            break;
        }
    }

    if song.title.is_empty() {
        return Err(AppError::UltrastarError("Missing song title".to_string()));
    }
    if song.artist.is_empty() {
        return Err(AppError::UltrastarError("Missing song artist".to_string()));
    }
    if song.bpm == 0.0 {
        return Err(AppError::UltrastarError("Missing song BPM".to_string()));
    }
    if song.hash.is_empty() {
        return Err(AppError::UltrastarError("Missing song hash".to_string()));
    }
    if song.audio.is_none() && song.video.is_none() {
        return Err(AppError::UltrastarError(
            "Song must have either audio or video file".to_string(),
        ));
    }
    // Nothing to sing (e.g. notes it couldn't read): the game would start it without lyrics or scoring.
    let has_notes = song
        .voices
        .iter()
        .any(|voice| voice.phrases.iter().any(|phrase| !phrase.notes.is_empty()));
    if !has_notes {
        return Err(AppError::UltrastarError("Song has no notes".to_string()));
    }

    Ok(song)
}

/// Reads a song file in whatever encoding it was saved in.
fn read_txt(txt: &str) -> Result<String, AppError> {
    let bytes = fs::read(txt)?;
    let mut detector = EncodingDetector::new(Iso2022JpDetection::Deny);
    detector.feed(&bytes, true);
    let encoding = detector.guess(None, Utf8Detection::Allow);
    let (content, _, _) = encoding.decode(&bytes);
    Ok(content.into_owned())
}

/// Whether a text file means to be a song: folders also hold readmes and lyrics.
pub fn is_song_file(txt: &str) -> bool {
    read_txt(txt).is_ok_and(|content| {
        content
            .lines()
            .filter_map(|line| line.trim_start().split_once(':'))
            .any(|(tag, _)| tag.trim_end().eq_ignore_ascii_case("#title"))
    })
}

pub fn parse_local_txt_file(
    txt: &str,
    song_dir: &str,
    files: &[FileEntry],
    media_base_url: &str,
) -> Result<LocalSong, AppError> {
    let song = parse_ultrastar_txt(&read_txt(txt)?)?;

    let find_file = |filename: &Option<String>| -> Option<&FileEntry> {
        if let Some(filename) = filename {
            let normalized_target = filename.nfc().collect::<String>().to_lowercase();
            files.iter().find(|f| {
                let normalized_file = f.filename.nfc().collect::<String>().to_lowercase();
                normalized_file == normalized_target
            })
        } else {
            None
        }
    };

    let create_url_from_file =
        |file_entry: Option<&FileEntry>| -> Result<Option<String>, AppError> {
            if let Some(file_entry) = file_entry {
                // The path as found below the (absolute) song folder; the `media://` handler
                // resolves and checks it on every request, so resolving it here too only cost a
                // realpath per file, and a failure rejected the whole song.
                let encoded = urlencoding::encode(&file_entry.path);
                Ok(Some(format!("{}/{}", media_base_url, encoded)))
            } else {
                Ok(None)
            }
        };

    let audio_file = find_file(&song.audio);
    let instrumental_file = find_file(&song.instrumental);
    let video_file = find_file(&song.video);
    let cover_file = find_file(&song.cover);
    let background_file = find_file(&song.background);

    if let (Some(name), None) = (&song.audio, audio_file) {
        return Err(AppError::UltrastarError(format!(
            "Audio file '{name}' was specified but not found"
        )));
    }

    for (kind, name, file) in [
        ("Instrumental", &song.instrumental, instrumental_file),
        ("Video", &song.video, video_file),
        ("Cover", &song.cover, cover_file),
        ("Background", &song.background, background_file),
    ] {
        if let (Some(name), None) = (name, file) {
            log::warn!("{kind} file '{name}' was specified but not found");
        }
    }

    let audio_url = create_url_from_file(audio_file)?;
    let instrumental_url = create_url_from_file(instrumental_file)?;
    let video_url = create_url_from_file(video_file)?;
    let cover_url = create_url_from_file(cover_file)?;
    let background_url = create_url_from_file(background_file)?;

    if audio_url.is_none() && video_url.is_none() {
        return Err(AppError::UltrastarError(
            "Song must have either audio or video file available".to_string(),
        ));
    }

    let replay_gain = audio_file.and_then(|file| get_replay_gain(&file.path).ok());

    let created_at = fs::metadata(txt).ok().and_then(|metadata| {
        metadata
            .created()
            .or_else(|_| metadata.modified())
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as f64)
    });

    Ok(LocalSong {
        voice_count: song.voices.len() as u32,
        song,
        txt_path: txt.to_string(),
        song_dir: song_dir.to_string(),
        audio_url,
        instrumental_url,
        video_url,
        cover_url,
        background_url,
        replay_gain_track_gain: replay_gain.as_ref().and_then(|rg| rg.track_gain),
        replay_gain_track_peak: replay_gain.as_ref().and_then(|rg| rg.track_peak),
        created_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    const HEADER: &str = "#TITLE:Song\n#ARTIST:Artist\n#BPM:120\n#MP3:song.mp3\n";

    fn parse(body: &str) -> Result<Song, AppError> {
        parse_ultrastar_txt(&format!("{HEADER}{body}"))
    }

    fn starts(song: &Song) -> Vec<Vec<(i32, i32, &str)>> {
        song.voices[0]
            .phrases
            .iter()
            .map(|phrase| {
                phrase
                    .notes
                    .iter()
                    .map(|n| (n.start_beat, n.txt_pitch, n.text.as_str()))
                    .collect()
            })
            .collect()
    }

    proptest! {
        #[test]
        fn relative_charts_match_absolute_charts(
            lines in prop::collection::vec((0..32i32, 1..16i32, -24..24i32, "[^\r\n]{1,16}"), 1..16),
            separator in prop::sample::select(vec![" ", "\t", "  "]),
        ) {
            let mut relative = String::from("#RELATIVE:YES\n");
            let mut absolute = String::new();
            let mut offset = 0;
            for (start, length, pitch, lyric) in lines {
                let next = start + length + 4;
                relative.push_str(&format!(":{separator}{start}{separator}{length}{separator}{pitch} {lyric}\n- {next}\n"));
                absolute.push_str(&format!(": {} {length} {pitch} {lyric}\n- {}\n", offset + start, offset + next));
                offset += next;
            }
            let relative = parse(&format!("{relative}E\n")).unwrap();
            let absolute = parse(&format!("{absolute}E\n")).unwrap();
            prop_assert_eq!(starts(&relative), starts(&absolute));
            for (a, b) in relative.voices[0].phrases.iter().zip(&absolute.voices[0].phrases) {
                prop_assert_eq!(a.disappear_beat, b.disappear_beat);
            }
        }

        #[test]
        fn malformed_metadata_never_panics(key in prop::sample::select(vec!["VERSION", "GAP", "BPM", "GENRE", "YEAR", "MEDLEYEND", "PREVIEW", "RELATIVE"]), value in ".{0,80}") {
            let _ = parse(&format!("#{key}:{value}\n: 0 2 0 Test\nE\n"));
        }
    }

    #[test]
    fn rejects_overflow_in_note_and_phrase_arithmetic() {
        for body in [
            ": 0 1 2147483647 A\nE\n",
            ": 2147483646 1 0 A\nE\n",
            ": 2147483647 1 0 A\nP2\nE\n",
            "#RELATIVE:YES\n- 2147483647\n: 1 1 0 A\nE\n",
            "#RELATIVE:YES\n: 0 1 0 A\n- 1 2147483647\n- 1 0\nE\n",
            "#RELATIVE:YES\n: 0 1 0 A\n- 1 -2147483648\n- 0 -1\nE\n",
        ] {
            assert!(parse(body).is_err(), "{body}");
        }
    }

    #[test]
    fn keeps_the_space_before_a_syllable() {
        let song = parse(": 0 4 0 Hel\n: 4 2 2  lo\nE\n").unwrap();
        assert_eq!(starts(&song), vec![vec![(0, 0, "Hel"), (4, 2, " lo")]]);
    }

    #[test]
    fn reads_notes_separated_by_tabs() {
        let song = parse(":\t0\t4\t0\tOne\n- 8\n*\t10 2\t3\tTwo\nE\n").unwrap();
        assert_eq!(
            starts(&song),
            vec![vec![(0, 0, "One")], vec![(10, 3, "Two")]]
        );
        assert!(matches!(
            song.voices[0].phrases[1].notes[0].note_type,
            NoteType::Golden
        ));
    }

    #[test]
    fn hashes_space_separated_notes_as_before() {
        // The hash keys the saved scores: it's made from the tag and the three numbers as written.
        let song = parse(": 0 4 0 One\nE\n").unwrap();
        let mut md5 = md5::Context::new();
        md5.consume(": 0 4 0");
        md5.consume("Song");
        md5.consume("Artist");
        assert_eq!(song.hash, format!("{:x}", md5.finalize()));
    }

    #[test]
    fn turns_relative_beats_into_absolute_ones() {
        let song =
            parse("#RELATIVE:YES\n: 0 4 0 One\n- 8\n: 0 4 3 Two\n- 6 10\n: 2 2 5 Three\nE\n")
                .unwrap();
        assert_eq!(
            starts(&song),
            vec![
                vec![(0, 0, "One")],
                vec![(8, 3, "Two")],
                vec![(20, 5, "Three")]
            ]
        );
        let disappear: Vec<i32> = song.voices[0]
            .phrases
            .iter()
            .map(|p| p.disappear_beat)
            .collect();
        assert_eq!(&disappear[..2], &[8, 14]);
    }

    #[test]
    fn starts_each_relative_voice_from_zero() {
        let song = parse("#RELATIVE:YES\nP1\n: 0 4 0 One\n- 8\n: 0 4 0 Two\nP2\n: 0 4 0 Uno\nE\n")
            .unwrap();
        assert_eq!(song.voices[1].phrases[0].notes[0].start_beat, 0);
        assert_eq!(song.voices[0].phrases[1].notes[0].start_beat, 8);
    }

    #[test]
    fn a_bad_optional_tag_doesnt_cost_the_song() {
        for tag in [
            "#START:",
            "#END:",
            "#GAP:",
            "#VIDEOGAP:",
            "#PREVIEWSTART:",
            "#MEDLEYSTARTBEAT:",
            "#MEDLEYEND:soon",
            "#YEAR:1999/2000",
            "#START:nan",
            "#VERSION:",
            "#VERSION:latest",
        ] {
            let song = parse(&format!("{tag}\n: 0 4 0 One\nE\n"));
            assert!(song.is_ok(), "{tag}: {song:?}");
        }
        let song = parse("#YEAR:1999/2000\n#START:nan\n#END:180000.5\n: 0 4 0 One\nE\n").unwrap();
        assert_eq!(
            (song.year, song.start, song.end),
            (None, None, Some(180001))
        );
    }

    #[test]
    fn a_bad_gap_or_tempo_is_still_an_error() {
        for tag in ["#GAP:soon", "#BPM:", "#BPM:nan"] {
            assert!(parse(&format!("{tag}\n: 0 4 0 One\nE\n")).is_err(), "{tag}");
        }
    }

    #[test]
    fn short_versions_count_like_full_ones() {
        for (written, version, start) in [
            ("1", "1.0.0", 2000.0),
            ("1.1", "1.1.0", 2000.0),
            ("v2.0", "2.0.0", 2.0),
        ] {
            let song = parse(&format!("#START:2\n#VERSION:{written}\n: 0 4 0 One\nE\n")).unwrap();
            assert_eq!(song.version.as_deref(), Some(version));
            assert_eq!(song.start, Some(start));
        }
    }

    #[test]
    fn rejects_a_song_without_notes() {
        assert!(parse("E\n").is_err());
        // Notes it can't read leave nothing to sing either.
        assert!(parse(": 0\nE\n").is_err());
    }

    /// What `fixtures/songs` must keep giving: hash, title and every syllable (`/` between lines, `//` between
    /// voices). The hashes are what the released v0.5.3 computes, except for the last two files, which it couldn't
    /// read. They key players' saved scores: when one changes, fix the parser and not this list.
    const PINNED: &[(&str, &str, &str, &str)] = &[
        (
            "plain.txt",
            "21458f4f961fa4f3219e134f7f3e97d7",
            "Paper Boats",
            "Pa|per| boats/float| a|way",
        ),
        (
            "bom-crlf.txt",
            "cf6d708a9e2d844bff2741c1d122f170",
            "Blaue Tür",
            "Blau|e/Tür",
        ),
        (
            "windows-1252.txt",
            "e28329b49c9e9a756047c266e1d011a5",
            "Schöne Grüße",
            "Schö|ne| Grü|ße/für| dich",
        ),
        (
            "windows-1250.txt",
            "9ca4891443eff97bf59903bc4c247cdf",
            "Żółta łódź",
            "Żół|ta| łódź/pły|nie| dziś| gdzieś",
        ),
        (
            "windows-1251.txt",
            "ddc55705521ffcacad86ebd1559d4b7f",
            "Бумажный кораблик",
            "Бу|маж|ный| ко|раб|лик",
        ),
        (
            "shift-jis.txt",
            "0e26c5f3aad627a5506aaebc82787d5c",
            "紙のふね",
            "か|み|の/ふ|ね",
        ),
        (
            "utf-16.txt",
            "d898ec1952c17f52f20ec8a52652f3a8",
            "Blå båt",
            "Blå| båt",
        ),
        (
            "duet.txt",
            "6035171a80e8fc83347ebf1deab372ea",
            "Two Boats",
            "Left/boat//Right/boat",
        ),
        (
            "duet-spaced.txt",
            "e9c740d0c742bff6e3ab0575c4fd91df",
            "Two Boats",
            "Left//Right",
        ),
        (
            "relative.txt",
            "accb6b7ce3a11a762bbe9e815779a57f",
            "Paper Boats",
            "Pa|per/boats/float",
        ),
        (
            "loose-spacing.txt",
            "c0fa508a6f08c8c5ef2de0868b33c61c",
            "Paper Boats",
            "Pa|per|// ~  ",
        ),
        (
            "comma-decimals.txt",
            "9e8a93836720a167ffdcfaf4725a2866",
            "Paper Boats",
            "Boat",
        ),
        (
            "version-2.txt",
            "9e8a93836720a167ffdcfaf4725a2866",
            "Paper Boats",
            "Boat",
        ),
        (
            "changed-title-tag.txt",
            "29319c8e3d4d08cef9120b483faad27b",
            "New Name",
            "Boat",
        ),
        (
            "tabs.txt",
            "d99bfb306af27dbcec98ca7aab365077",
            "Paper Boats",
            "Pa|per/ boats",
        ),
        (
            "bad-tags.txt",
            "9e8a93836720a167ffdcfaf4725a2866",
            "Paper Boats",
            "Boat",
        ),
    ];

    #[test]
    fn songs_keep_their_hash_and_text() {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/songs");
        assert_eq!(
            fs::read_dir(dir).unwrap().count(),
            PINNED.len(),
            "every file is pinned"
        );

        for (file, hash, title, text) in PINNED {
            let content = read_txt(&format!("{dir}/{file}")).unwrap();
            let song = parse_ultrastar_txt(&content).unwrap_or_else(|e| panic!("{file}: {e}"));
            let line = |phrase: &Phrase| {
                let syllables: Vec<&str> = phrase.notes.iter().map(|n| n.text.as_str()).collect();
                syllables.join("|")
            };
            let voice = |voice: &Voice| {
                let lines: Vec<String> = voice.phrases.iter().map(line).collect();
                lines.join("/")
            };
            let sung = song.voices.iter().map(voice).collect::<Vec<_>>().join("//");
            assert_eq!(
                (song.title.as_str(), sung.as_str()),
                (*title, *text),
                "{file}"
            );
            assert_eq!(
                song.hash, *hash,
                "{file}: its players would lose their scores"
            );
        }
    }
}
