use super::{
    processor::{AudioInput, Processor},
    types::MicrophoneOptions,
};
use crate::{error::AppError, state::ProcessorMap};
use cpal::traits::{DeviceTrait, StreamTrait};
use cpal::{Device, Stream, StreamConfig};
use ringbuf::{traits::Producer, HeapProd};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

/// Manages input stream setup and audio routing
pub struct InputStreamManager;

impl InputStreamManager {
    /// Opens an input stream per device. One that fails is logged and left out, its microphones
    /// without a processor like ones that aren't connected. Fails when none could be opened.
    pub fn setup_input_streams(
        devices: Vec<(Device, StreamConfig, Vec<usize>)>,
        options: &[MicrophoneOptions],
        processor_map: ProcessorMap,
        mut output_producers: HashMap<usize, HeapProd<f32>>,
        playback_enabled: Arc<AtomicBool>,
    ) -> Result<Vec<Stream>, AppError> {
        let mut streams = Vec::new();
        let mut failure: Option<AppError> = None;
        let playback_enabled_clone = playback_enabled.clone();

        for (device, config, mic_indices) in devices {
            let channels = config.channels as usize;
            let sample_rate = config.sample_rate;
            log::info!(
                "Microphone input {} for mics {:?}: {:?}",
                device.id().map(|id| id.to_string()).unwrap_or_default(),
                mic_indices,
                config
            );

            // Each mic gets a processor (reader side, behind the lock) and a
            // paired lock-free audio input (written by the callback).
            let mut processors: HashMap<usize, Arc<Mutex<Processor>>> = HashMap::new();
            let mut inputs: HashMap<usize, AudioInput> = HashMap::new();
            for &index in &mic_indices {
                let mic_option = options[index].clone();
                let (processor, input) = Processor::new(mic_option, sample_rate);
                processors.insert(index, Arc::new(Mutex::new(processor)));
                inputs.insert(index, input);
            }

            // Move (not clone) each producer to the single input callback that
            // writes to it; the ring buffer is lock-free SPSC.
            let device_output_producers: HashMap<usize, HeapProd<f32>> = mic_indices
                .iter()
                .filter_map(|&index| {
                    output_producers
                        .remove(&index)
                        .map(|producer| (index, producer))
                })
                .collect();

            let input_callback = Self::create_input_callback(
                mic_indices,
                options,
                channels,
                inputs,
                device_output_producers,
                playback_enabled_clone.clone(),
            );

            let stream = device
                .build_input_stream(
                    config,
                    input_callback,
                    |err| log::error!("Input stream error: {}", err),
                    None,
                )
                .and_then(|stream| stream.play().map(|()| stream));
            match stream {
                Ok(stream) => {
                    streams.push(stream);
                    processor_map
                        .write()
                        .unwrap_or_else(|poisoned| poisoned.into_inner())
                        .extend(processors);
                }
                Err(error) => {
                    log::error!("Microphone input failed: {error}");
                    failure = Some(error.into());
                }
            }
        }

        if streams.is_empty() {
            return Err(failure.unwrap_or_else(|| {
                AppError::RecorderError("No microphone is connected".to_string())
            }));
        }
        Ok(streams)
    }

    /// The callback only writes to the lock-free [`AudioInput`] (and playback)
    /// producers; it never locks the processors, so the audio thread is never
    /// blocked by pitch computation.
    fn create_input_callback(
        mic_indices: Vec<usize>,
        options: &[MicrophoneOptions],
        channels: usize,
        mut inputs: HashMap<usize, AudioInput>,
        mut device_output_producers: HashMap<usize, HeapProd<f32>>,
        playback_enabled: Arc<AtomicBool>,
    ) -> impl FnMut(&[f32], &cpal::InputCallbackInfo) + Send + 'static {
        let options_map: HashMap<usize, MicrophoneOptions> = mic_indices
            .iter()
            .map(|&index| (index, options[index].clone()))
            .collect();

        // Reusable scratch buffers so the realtime input callback never allocates.
        let mut channel_buffer: Vec<f32> = Vec::with_capacity(super::types::DEFAULT_BUFFER_SIZE);
        let mut gained_buffer: Vec<f32> = Vec::with_capacity(super::types::DEFAULT_BUFFER_SIZE);

        move |data: &[f32], _: &cpal::InputCallbackInfo| {
            for (&index, option) in &options_map {
                // A channel the device doesn't have (saved for another device) would read
                // the next frame's samples: take its last channel instead.
                let channel = (option.channel as usize).min(channels.saturating_sub(1));
                channel_buffer.clear();
                channel_buffer.extend(data.iter().skip(channel).step_by(channels).copied());

                if let Some(input) = inputs.get_mut(&index) {
                    input.push_audio_data(&channel_buffer);
                }

                if playback_enabled.load(Ordering::Relaxed) {
                    if let Some(producer) = device_output_producers.get_mut(&index) {
                        gained_buffer.clear();
                        gained_buffer.extend(
                            channel_buffer
                                .iter()
                                .map(|&s| (s * option.gain).clamp(-1.0, 1.0)),
                        );
                        let _ = producer.push_slice(&gained_buffer);
                    }
                }
            }
        }
    }
}
