use super::{
    clock::now_ns,
    processor::{AudioInput, Processor},
    supervisor::OpenInput,
    types::MicrophoneOptions,
};
use crate::state::ProcessorMap;
use cpal::traits::{DeviceTrait, StreamTrait};
use cpal::{Device, ErrorKind, Stream, StreamConfig};
use ringbuf::{HeapProd, traits::Producer};
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};

/// Manages input stream setup and audio routing
pub struct InputStreamManager;

impl InputStreamManager {
    /// Opens an input stream per device. One that fails is logged and left out.
    pub fn setup_input_streams(
        devices: Vec<(Device, StreamConfig, Vec<usize>)>,
        options: &[MicrophoneOptions],
        processor_map: &ProcessorMap,
        mut output_producers: HashMap<usize, HeapProd<f32>>,
        level: log::Level,
    ) -> Vec<OpenInput<Stream>> {
        let mut opened = Vec::new();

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

            let last_audio_ns = Arc::new(AtomicU64::new(now_ns()));
            let lost = Arc::new(AtomicBool::new(false));
            let input_callback = Self::create_input_callback(
                &mic_indices,
                options,
                channels,
                inputs,
                device_output_producers,
                last_audio_ns.clone(),
            );

            let device_lost = lost.clone();
            let stream = device
                .build_input_stream(
                    config,
                    input_callback,
                    move |error| {
                        let gone = matches!(
                            error.kind(),
                            ErrorKind::DeviceNotAvailable
                                | ErrorKind::StreamInvalidated
                                | ErrorKind::HostUnavailable
                        );
                        // Some drivers repeat it until the stream is closed.
                        if !gone || !device_lost.swap(true, Ordering::Relaxed) {
                            log::error!("Input stream error: {error}");
                        }
                    },
                    None,
                )
                .and_then(|stream| stream.play().map(|()| stream));
            match stream {
                Ok(stream) => {
                    processor_map
                        .write()
                        .unwrap_or_else(|poisoned| poisoned.into_inner())
                        .extend(processors);
                    opened.push(OpenInput {
                        stream,
                        mics: mic_indices,
                        lost,
                        last_audio_ns,
                    });
                }
                Err(error) => log::log!(level, "Microphone input failed: {error}"),
            }
        }

        opened
    }

    /// The callback only writes to the lock-free [`AudioInput`] (and playback)
    /// producers; it never locks the processors, so the audio thread is never
    /// blocked by pitch computation.
    fn create_input_callback(
        mic_indices: &[usize],
        options: &[MicrophoneOptions],
        channels: usize,
        mut inputs: HashMap<usize, AudioInput>,
        mut device_output_producers: HashMap<usize, HeapProd<f32>>,
        last_audio_ns: Arc<AtomicU64>,
    ) -> impl FnMut(&[f32], &cpal::InputCallbackInfo) + Send + 'static {
        let options_map: HashMap<usize, MicrophoneOptions> = mic_indices
            .iter()
            .map(|&index| (index, options[index].clone()))
            .collect();

        // Reusable scratch buffers so the realtime input callback never allocates.
        let mut channel_buffer: Vec<f32> = Vec::with_capacity(super::types::DEFAULT_BUFFER_SIZE);
        let mut gained_buffer: Vec<f32> = Vec::with_capacity(super::types::DEFAULT_BUFFER_SIZE);

        move |data: &[f32], _: &cpal::InputCallbackInfo| {
            last_audio_ns.store(now_ns(), Ordering::Release);
            for (&index, option) in &options_map {
                // A channel the device doesn't have (saved for another device) would read
                // the next frame's samples: take its last channel instead.
                let channel = (option.channel as usize).min(channels.saturating_sub(1));
                channel_buffer.clear();
                channel_buffer.extend(data.iter().skip(channel).step_by(channels).copied());

                if let Some(input) = inputs.get_mut(&index) {
                    input.push_audio_data(&channel_buffer);
                }

                // Only while the microphones are played back.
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
