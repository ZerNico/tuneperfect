use lofty::{
    config::ParseOptions,
    file::FileType,
    file::TaggedFileExt,
    probe::Probe,
    tag::{ItemKey, Tag, TagType},
};
use serde::Serialize;

use crate::error::AppError;

#[derive(Debug, Serialize)]
pub struct ReplayGainInfo {
    pub track_gain: Option<f32>,
    pub track_peak: Option<f32>,
    pub album_gain: Option<f32>,
    pub album_peak: Option<f32>,
}

fn parse_replay_gain(value: Option<&str>) -> Option<f32> {
    value.and_then(|s| s.trim_end_matches(" dB").parse::<f32>().ok())
}

fn parse_opus_r128_gain(value: Option<&str>) -> Option<f32> {
    value.and_then(|s| {
        // Opus R128 gain values are stored as integers
        // Divide by 256 to get dB, then add 5 dB to compensate for -23 LUFS vs -18 LUFS
        s.parse::<i32>().ok().map(|gain_int| {
            let gain_db = gain_int as f32 / 256.0;
            gain_db + 5.0
        })
    })
}

pub fn get_replay_gain(path: &str) -> Result<ReplayGainInfo, AppError> {
    // Only the tags: reading the audio properties (which can mean seeking through the file) and
    // copying embedded cover art would be most of the scan's time for a value from the tags.
    let file = Probe::open(path)?
        .options(
            ParseOptions::new()
                .read_properties(false)
                .read_cover_art(false),
        )
        .read()?;

    let tag = match file.primary_tag().or_else(|| file.first_tag()) {
        Some(tag) => tag,
        None => {
            return Ok(ReplayGainInfo {
                track_gain: None,
                track_peak: None,
                album_gain: None,
                album_peak: None,
            });
        }
    };

    if file.file_type() == FileType::Opus {
        return Ok(ReplayGainInfo {
            track_gain: parse_opus_r128_gain(get_custom_string(tag, "R128_TRACK_GAIN")),
            track_peak: None,
            album_gain: parse_opus_r128_gain(get_custom_string(tag, "R128_ALBUM_GAIN")),
            album_peak: None,
        });
    }

    Ok(ReplayGainInfo {
        track_gain: parse_replay_gain(tag.get_string(ItemKey::ReplayGainTrackGain)),
        track_peak: parse_replay_gain(tag.get_string(ItemKey::ReplayGainTrackPeak)),
        album_gain: parse_replay_gain(tag.get_string(ItemKey::ReplayGainAlbumGain)),
        album_peak: parse_replay_gain(tag.get_string(ItemKey::ReplayGainAlbumPeak)),
    })
}

/// Reads a non-standard tag value (e.g. Opus R128 gain) by its raw Vorbis
/// comment key, which lofty does not expose as a typed [`ItemKey`].
fn get_custom_string<'a>(tag: &'a Tag, key: &str) -> Option<&'a str> {
    let item_key = ItemKey::from_key(TagType::VorbisComments, key)?;
    tag.get_string(item_key)
}
