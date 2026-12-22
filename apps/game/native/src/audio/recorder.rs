use super::{
    clock::now_ns,
    device::DeviceManager,
    input::InputStreamManager,
    output::OutputMixer,
    supervisor::{CHECK_INTERVAL, OpenInput, Supervisor},
    types::MicrophoneOptions,
    worker::AnalysisWorker,
};
use crate::{
    error::AppError,
    state::{ProcessorMap, state},
};
use cpal::Stream;
use std::{collections::HashMap, rc::Rc, sync::mpsc, thread};

/// Manages audio recording and playback
pub struct Recorder {
    stop_tx: mpsc::Sender<()>,
    thread_handle: Option<thread::JoinHandle<()>>,
}

impl Recorder {
    /// Starts recording and returns once every connected microphone was opened. Ones that are
    /// missing, or drop out later, are picked up as soon as they're back (see [`Supervisor`]).
    pub fn new(
        processors: ProcessorMap,
        options: Vec<MicrophoneOptions>,
        playback_enabled: bool,
        playback_volume: f32,
    ) -> Result<Self, AppError> {
        let (stop_tx, stop_rx) = mpsc::channel();
        let (started_tx, started_rx) = mpsc::channel();

        // The streams live and die on this thread: cpal's can't be moved to another one.
        let thread_handle = thread::spawn(move || {
            let mic_count = options.len();
            let map = processors.clone();
            // Trying again every few seconds mustn't fill the log.
            let mut level = log::Level::Warn;
            let open = Box::new(move |mics: &[usize]| {
                let playback = playback_enabled.then_some(playback_volume);
                let opened = Self::open_streams(&map, &options, mics, playback, level)
                    .unwrap_or_else(|error| {
                        log::log!(level, "Couldn't look for microphones: {error}");
                        Vec::new()
                    });
                level = log::Level::Debug;
                opened
            });
            let mut supervisor =
                Supervisor::start(mic_count, processors.clone(), &state().missing_mics, open);
            // Drains the microphones continuously (so their queues never overflow) and streams pitch.
            let _analysis = AnalysisWorker::start(processors, &state().pitch_sinks);
            let _ = started_tx.send(());

            // Until the recorder is dropped.
            while let Err(mpsc::RecvTimeoutError::Timeout) = stop_rx.recv_timeout(CHECK_INTERVAL) {
                supervisor.check(now_ns());
            }
        });

        let recorder = Self {
            stop_tx,
            thread_handle: Some(thread_handle),
        };
        started_rx
            .recv()
            .map_err(|_| AppError::RecorderError("The recording thread crashed".to_string()))?;
        Ok(recorder)
    }

    /// Opens the microphones at `mics`, and with a `playback` volume an output they're heard on.
    /// Ones opened later get an output of their own, so the first ones' sound isn't interrupted.
    fn open_streams(
        processors: &ProcessorMap,
        options: &[MicrophoneOptions],
        mics: &[usize],
        playback: Option<f32>,
        level: log::Level,
    ) -> Result<Vec<OpenInput<MicStream>>, AppError> {
        let device_manager = DeviceManager::new()?;
        let input_devices = device_manager.find_input_devices(options, mics, level)?;
        if input_devices.is_empty() {
            return Ok(Vec::new());
        }

        let input_sample_rates: Vec<u32> = if playback.is_some() {
            let mut rates = vec![0u32; options.len()];
            for (_, config, mic_indices) in &input_devices {
                let sample_rate = config.sample_rate;
                for &index in mic_indices {
                    if index < rates.len() {
                        rates[index] = sample_rate;
                    }
                }
            }
            rates
        } else {
            Vec::new()
        };

        // Resolve the output config once (and reuse it for both the mixer and the
        // output stream) so the mixer's resampler targets the exact rate the
        // output stream runs at. Prefer matching the input rate to skip resampling.
        let desired_output_rate = input_sample_rates.iter().copied().find(|&rate| rate != 0);
        // Without a working output the microphones still count: only hearing yourself is lost.
        let output = playback
            .map(|_| {
                let (device, config) = device_manager.get_output_config(desired_output_rate)?;
                let mixer =
                    OutputMixer::new(options.len(), &input_sample_rates, config.sample_rate)?;
                Ok::<_, AppError>((mixer, device, config))
            })
            .transpose()
            .unwrap_or_else(|error| {
                log::warn!("Microphone playback is off: {error}");
                None
            });
        let (mut output_mixer, output_config) = match output {
            Some((mixer, device, config)) => (Some(mixer), Some((device, config))),
            None => (None, None),
        };

        // Move each producer out of the mixer to the input side. The matching
        // consumer stays in the mixer and is read by the output callback.
        let output_producers: HashMap<usize, _> = if let Some(mixer) = &mut output_mixer {
            (0..options.len())
                .filter_map(|index| mixer.take_producer(index).map(|producer| (index, producer)))
                .collect()
        } else {
            HashMap::new()
        };

        let inputs = InputStreamManager::setup_input_streams(
            input_devices,
            options,
            processors,
            output_producers,
            level,
        );

        // Shared by the inputs heard on it: it closes with the last of them.
        let mut output_stream = None;
        if let (Some(volume), Some(mixer), Some((device, config))) =
            (playback, output_mixer, output_config)
        {
            match mixer.create_output_stream(device, config, volume) {
                Ok(stream) => output_stream = Some(Rc::new(stream)),
                Err(error) => log::warn!("Microphone playback is off: {error}"),
            }
        }

        Ok(inputs
            .into_iter()
            .map(|input| OpenInput {
                stream: MicStream {
                    _input: input.stream,
                    _output: output_stream.clone(),
                },
                mics: input.mics,
                lost: input.lost,
                last_audio_ns: input.last_audio_ns,
            })
            .collect())
    }
}

/// An open input device and the output its microphones are heard on.
struct MicStream {
    _input: Stream,
    _output: Option<Rc<Stream>>,
}

impl Drop for Recorder {
    fn drop(&mut self) {
        let _ = self.stop_tx.send(());
        if let Some(handle) = self.thread_handle.take() {
            let _ = handle.join();
        }
    }
}
