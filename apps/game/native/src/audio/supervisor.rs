//! Keeps the microphones of a recording running: notices the ones that drop out and gets them back.

use std::sync::{
    Arc, RwLock,
    atomic::{AtomicBool, AtomicU64, Ordering},
};
use std::time::Duration;

use super::clock::now_ns;
use crate::state::ProcessorMap;

/// How often the supervisor looks after the microphones.
pub const CHECK_INTERVAL: Duration = Duration::from_millis(500);
/// How long to wait before trying to open missing microphones again. Looking for them asks every
/// audio device what it can do, which isn't free.
const RETRY_NS: u64 = 3_000_000_000;
/// Without new audio for this long a microphone counts as gone: not every driver reports it.
/// Bluetooth headsets take a second or two to start.
const STALL_NS: u64 = 4_000_000_000;

/// A running input device. Dropping it closes the device.
pub struct OpenInput<S> {
    pub stream: S,
    /// The microphones (by their index in the recording) that record from it.
    pub mics: Vec<usize>,
    /// Set by the driver once the device is gone.
    pub lost: Arc<AtomicBool>,
    /// When audio last arrived, on the [`now_ns`] clock.
    pub last_audio_ns: Arc<AtomicU64>,
}

impl<S> OpenInput<S> {
    fn is_gone(&self, now: u64) -> bool {
        self.lost.load(Ordering::Relaxed)
            || now.saturating_sub(self.last_audio_ns.load(Ordering::Acquire)) > STALL_NS
    }
}

/// Opens the given microphones; the ones that can't be opened right now are left out.
pub type Open<S> = Box<dyn FnMut(&[usize]) -> Vec<OpenInput<S>>>;

pub struct Supervisor<S> {
    open: Open<S>,
    inputs: Vec<OpenInput<S>>,
    mic_count: usize,
    processors: ProcessorMap,
    missing: &'static MissingMics,
    last_try_ns: u64,
}

impl<S> Supervisor<S> {
    /// Opens all `mic_count` microphones. Any number of them may be missing.
    pub fn start(
        mic_count: usize,
        processors: ProcessorMap,
        missing: &'static MissingMics,
        open: Open<S>,
    ) -> Self {
        let mut supervisor = Self {
            open,
            inputs: Vec::new(),
            mic_count,
            processors,
            missing,
            last_try_ns: 0,
        };
        supervisor.open_missing(now_ns());
        supervisor
    }

    fn missing_mics(&self) -> Vec<usize> {
        (0..self.mic_count)
            .filter(|mic| !self.inputs.iter().any(|input| input.mics.contains(mic)))
            .collect()
    }

    fn open_missing(&mut self, now: u64) {
        let wanted = self.missing_mics();
        if !wanted.is_empty() {
            self.last_try_ns = now;
            let opened = (self.open)(&wanted);
            self.inputs.extend(opened);
        }
        self.missing.set(self.missing_mics());
    }

    /// Lets go of microphones that are gone and tries to get missing ones back.
    pub fn check(&mut self, now: u64) {
        let gone: Vec<_> = self
            .inputs
            .extract_if(.., |input| input.is_gone(now))
            .collect();
        if !gone.is_empty() {
            let mut processors = self.processors.write().unwrap_or_else(|e| e.into_inner());
            for mic in gone.iter().flat_map(|input| &input.mics) {
                log::warn!("Microphone {mic} dropped out");
                processors.remove(mic);
            }
            drop(processors);
            drop(gone);
            self.missing.set(self.missing_mics());
        }
        if now.saturating_sub(self.last_try_ns) >= RETRY_NS {
            self.open_missing(now);
        }
    }
}

impl<S> Drop for Supervisor<S> {
    fn drop(&mut self) {
        self.inputs.clear();
        self.processors
            .write()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
        self.missing.set(Vec::new());
    }
}

/// Receives the missing microphones' indices.
pub type MissingSink = Arc<dyn Fn(Vec<u32>) + Send + Sync>;

/// Which microphones of the current recording are missing, and who wants to know. Lives in the app
/// state like the pitch subscribers, so a subscription carries over when the recording restarts.
#[derive(Default)]
pub struct MissingMics(RwLock<MissingState>);

#[derive(Default)]
struct MissingState {
    mics: Vec<u32>,
    next_id: u32,
    sinks: Vec<(u32, MissingSink)>,
}

impl MissingMics {
    /// `sink` hears the current state right away, then every change.
    pub fn subscribe(&self, sink: MissingSink) -> u32 {
        let mut state = self.0.write().unwrap_or_else(|e| e.into_inner());
        sink(state.mics.clone());
        let id = state.next_id;
        state.next_id += 1;
        state.sinks.push((id, sink));
        id
    }

    pub fn unsubscribe(&self, id: u32) {
        let mut state = self.0.write().unwrap_or_else(|e| e.into_inner());
        state.sinks.retain(|(sink_id, _)| *sink_id != id);
    }

    fn set(&self, mics: Vec<usize>) {
        let mics: Vec<u32> = mics.into_iter().map(|mic| mic as u32).collect();
        let mut state = self.0.write().unwrap_or_else(|e| e.into_inner());
        if state.mics == mics {
            return;
        }
        for (_, sink) in &state.sinks {
            sink(mics.clone());
        }
        state.mics = mics;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    /// Two microphones on devices of their own that a test plugs in and out.
    struct Devices {
        plugged: Arc<Mutex<Vec<usize>>>,
        opened: Arc<Mutex<Vec<OpenedHandle>>>,
        changes: Arc<Mutex<Vec<Vec<u32>>>>,
        supervisor: Supervisor<()>,
    }

    struct OpenedHandle {
        mic: usize,
        lost: Arc<AtomicBool>,
        last_audio_ns: Arc<AtomicU64>,
    }

    impl Devices {
        fn new(plugged: &[usize]) -> Self {
            let plugged = Arc::new(Mutex::new(plugged.to_vec()));
            let opened = Arc::new(Mutex::new(Vec::new()));
            let changes = Arc::new(Mutex::new(Vec::new()));
            let missing: &'static MissingMics = Box::leak(Box::default());
            let log = changes.clone();
            missing.subscribe(Arc::new(move |mics| log.lock().unwrap().push(mics)));

            let (available, handles) = (plugged.clone(), opened.clone());
            let open: Open<()> = Box::new(move |mics| {
                let available = available.lock().unwrap();
                mics.iter()
                    .filter(|mic| available.contains(mic))
                    .map(|&mic| {
                        let input = OpenInput {
                            stream: (),
                            mics: vec![mic],
                            lost: Arc::default(),
                            last_audio_ns: Arc::new(AtomicU64::new(now_ns())),
                        };
                        handles.lock().unwrap().push(OpenedHandle {
                            mic,
                            lost: input.lost.clone(),
                            last_audio_ns: input.last_audio_ns.clone(),
                        });
                        input
                    })
                    .collect()
            });
            let supervisor = Supervisor::start(2, ProcessorMap::default(), missing, open);
            Self {
                plugged,
                opened,
                changes,
                supervisor,
            }
        }

        /// Which microphones were opened, in order.
        fn opened(&self) -> Vec<usize> {
            self.opened.lock().unwrap().iter().map(|h| h.mic).collect()
        }

        fn changes(&self) -> Vec<Vec<u32>> {
            self.changes.lock().unwrap().clone()
        }

        /// Audio keeps arriving on every device up to `now`.
        fn hear(&self, now: u64) {
            for handle in self.opened.lock().unwrap().iter() {
                handle.last_audio_ns.store(now, Ordering::Release);
            }
        }
    }

    #[test]
    fn a_microphone_that_drops_out_comes_back_without_touching_the_other() {
        let mut devices = Devices::new(&[0, 1]);
        assert_eq!(devices.opened(), [0, 1]);

        devices.plugged.lock().unwrap().retain(|&mic| mic != 1);
        devices.opened.lock().unwrap()[1]
            .lost
            .store(true, Ordering::Relaxed);
        let start = now_ns();
        devices.hear(start);
        devices.supervisor.check(start);
        assert_eq!(devices.changes(), [vec![], vec![1]]);

        // Still unplugged: nothing new to report.
        devices.hear(start + RETRY_NS);
        devices.supervisor.check(start + RETRY_NS);
        assert_eq!(devices.changes(), [vec![], vec![1]]);

        devices.plugged.lock().unwrap().push(1);
        devices.hear(start + 2 * RETRY_NS);
        devices.supervisor.check(start + 2 * RETRY_NS);
        assert_eq!(devices.changes(), [vec![], vec![1], vec![]]);
        assert_eq!(devices.opened(), [0, 1, 1]);
    }

    #[test]
    fn a_microphone_that_goes_silent_without_an_error_counts_as_gone() {
        let mut devices = Devices::new(&[0, 1]);
        devices.plugged.lock().unwrap().clear();
        let later = now_ns() + STALL_NS + 1_000_000_000;
        devices.opened.lock().unwrap()[0]
            .last_audio_ns
            .store(later, Ordering::Release);
        devices.supervisor.check(later);
        assert_eq!(devices.changes(), [vec![], vec![1]]);
    }

    #[test]
    fn a_recording_starts_without_any_microphone_and_ends_clean() {
        let devices = Devices::new(&[]);
        assert_eq!(devices.changes(), [vec![], vec![0, 1]]);
        let changes = devices.changes.clone();
        drop(devices);
        assert_eq!(changes.lock().unwrap().last(), Some(&vec![]));
    }
}
