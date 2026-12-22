use super::{
    device::DeviceManager, input::InputStreamManager, output::OutputMixer,
    types::MicrophoneOptions, worker::AnalysisWorker,
};
use crate::{
    error::AppError,
    state::{ProcessorMap, state},
};
use cpal::Stream;
use std::{
    collections::HashMap,
    sync::{Arc, atomic::AtomicBool, mpsc},
    thread,
};

/// Manages audio recording and playback
pub struct Recorder {
    stop_tx: mpsc::Sender<()>,
    thread_handle: Option<thread::JoinHandle<()>>,
}

impl Recorder {
    /// Starts recording and returns once at least one microphone runs, or why none does. A
    /// microphone or playback output that can't be opened doesn't keep the others from recording.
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
            let streams = Self::open_streams(
                processors.clone(),
                options,
                playback_enabled,
                playback_volume,
            );
            let _streams = match streams {
                Ok(streams) => streams,
                Err(error) => {
                    log::error!("Recording failed: {error}");
                    let _ = started_tx.send(Err(error));
                    return;
                }
            };
            // Drains the microphones continuously (so their queues never overflow) and streams pitch.
            let _analysis = AnalysisWorker::start(processors, &state().pitch_sinks);
            let _ = started_tx.send(Ok(()));
            // Until the recorder is dropped.
            let _ = stop_rx.recv();
        });

        let recorder = Self {
            stop_tx,
            thread_handle: Some(thread_handle),
        };
        started_rx
            .recv()
            .map_err(|_| AppError::RecorderError("The recording thread crashed".to_string()))??;
        Ok(recorder)
    }

    /// Opens the microphones, and the output they're played back on if that's enabled.
    fn open_streams(
        processors: ProcessorMap,
        options: Vec<MicrophoneOptions>,
        playback_enabled: bool,
        playback_volume: f32,
    ) -> Result<Vec<Stream>, AppError> {
        let device_manager = DeviceManager::new()?;
        let input_devices = device_manager.find_input_devices(&options)?;

        let input_sample_rates: Vec<u32> = if playback_enabled {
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
        let output = playback_enabled
            .then(|| {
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

        let playback = Arc::new(AtomicBool::new(output_mixer.is_some()));
        let mut streams = InputStreamManager::setup_input_streams(
            input_devices,
            &options,
            processors,
            output_producers,
            playback,
        )?;

        if let (Some(mixer), Some((device, config))) = (output_mixer, output_config) {
            match mixer.create_output_stream(device, config, playback_volume) {
                Ok(stream) => streams.push(stream),
                Err(error) => log::warn!("Microphone playback is off: {error}"),
            }
        }

        Ok(streams)
    }
}

impl Drop for Recorder {
    fn drop(&mut self) {
        let _ = self.stop_tx.send(());
        if let Some(handle) = self.thread_handle.take() {
            let _ = handle.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_start_without_any_connected_microphone_fails() {
        let missing = MicrophoneOptions {
            device_id: Some("nowhere:0".into()),
            name: "Not a microphone".into(),
            channel: 0,
            gain: 1.0,
            threshold: 1.0,
            delay: 0.0,
        };
        let processors = ProcessorMap::default();
        assert!(Recorder::new(processors.clone(), vec![missing], false, 0.0).is_err());
        assert!(processors.read().unwrap().is_empty());
    }
}
