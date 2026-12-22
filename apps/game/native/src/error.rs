use serde::Serialize;
use thiserror::Error;

#[derive(Error, Debug, Serialize, specta::Type)]
#[serde(tag = "type", content = "data")]
#[expect(
    clippy::enum_variant_names,
    reason = "variant names are serialized error tags"
)]
pub enum AppError {
    #[error("io error: {0}")]
    IoError(String),

    #[error("lofty error: {0}")]
    LoftyError(String),

    #[error("recorder error: {0}")]
    RecorderError(String),

    #[error("processor error: {0}")]
    ProcessorError(String),

    #[error("cpal error: {0}")]
    CpalError(String),

    #[error("ultrastar error: {0}")]
    UltrastarError(String),

    #[error("usdb error: {0}")]
    UsdbError(String),
}

impl AppError {
    /// What went wrong, without the kind of error in front.
    pub fn into_message(self) -> String {
        match self {
            Self::IoError(message)
            | Self::LoftyError(message)
            | Self::RecorderError(message)
            | Self::ProcessorError(message)
            | Self::CpalError(message)
            | Self::UltrastarError(message)
            | Self::UsdbError(message) => message,
        }
    }
}

macro_rules! impl_from_errors {
    ($(($error:ty, $variant:ident)),*) => {
        $(
            impl From<$error> for AppError {
                fn from(e: $error) -> Self {
                    AppError::$variant(e.to_string())
                }
            }
        )*
    };
}

impl_from_errors!(
    (std::io::Error, IoError),
    (lofty::error::FileParseError, LoftyError),
    (cpal::Error, CpalError)
);
