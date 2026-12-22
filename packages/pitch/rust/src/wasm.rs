//! The phone's WebAssembly interface: plain exports over linear memory, no bindings generator.
//!
//! JavaScript creates a session for its sample rate, writes samples into the session's input
//! buffer, calls `pitch_push` and reads the frames it returns from the output buffer, three
//! numbers each: the frame's end sample, its pitch in Hz (-1 without one) and its level.
//! Memory can grow during any call, so views on it are made again after each one.

use crate::{Analyzer, Frame};

/// Most samples one push takes: an AudioWorklet hands over 128 at a time.
pub const INPUT_CAPACITY: usize = 4096;
/// Numbers per frame in the output.
pub const FRAME_STRIDE: usize = 3;

pub struct Session {
    analyzer: Analyzer,
    input: Vec<f32>,
    frames: Vec<Frame>,
    output: Vec<f64>,
}

/// A new analysis at `sample_rate`, with the level a window must exceed (percent of full scale).
#[unsafe(no_mangle)]
pub extern "C" fn pitch_create(sample_rate: u32, threshold: f32) -> *mut Session {
    Box::into_raw(Box::new(Session {
        analyzer: Analyzer::new(sample_rate, threshold),
        input: vec![0.0; INPUT_CAPACITY],
        frames: Vec::with_capacity(64),
        output: Vec::with_capacity(64 * FRAME_STRIDE),
    }))
}

/// Where to write up to `INPUT_CAPACITY` samples for the next push.
///
/// # Safety
/// `session` comes from `pitch_create` and wasn't destroyed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pitch_input(session: *mut Session) -> *mut f32 {
    unsafe { (*session).input.as_mut_ptr() }
}

/// Analyses the first `len` samples of the input; returns how many frames they completed.
///
/// # Safety
/// `session` comes from `pitch_create` and wasn't destroyed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pitch_push(session: *mut Session, len: u32) -> u32 {
    let session = unsafe { &mut *session };
    let len = (len as usize).min(INPUT_CAPACITY);
    session.frames.clear();
    session
        .analyzer
        .push(&session.input[..len], &mut session.frames);

    session.output.clear();
    for frame in &session.frames {
        session.output.extend_from_slice(&[
            frame.end_sample as f64,
            f64::from(frame.hz),
            f64::from(frame.level),
        ]);
    }
    session.frames.len() as u32
}

/// The frames of the last push, `FRAME_STRIDE` numbers each.
///
/// # Safety
/// `session` comes from `pitch_create` and wasn't destroyed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pitch_output(session: *mut Session) -> *const f64 {
    unsafe { (*session).output.as_ptr() }
}

/// Changes the level a window must exceed, in percent of full scale.
///
/// # Safety
/// `session` comes from `pitch_create` and wasn't destroyed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pitch_set_threshold(session: *mut Session, threshold: f32) {
    unsafe { (*session).analyzer.set_threshold(threshold) };
}

/// # Safety
/// `session` comes from `pitch_create`; it can't be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pitch_destroy(session: *mut Session) {
    drop(unsafe { Box::from_raw(session) });
}
