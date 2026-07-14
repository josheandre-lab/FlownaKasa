use serde::Serialize;

pub type AppResult<T> = Result<T, AppError>;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    Validation(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Conflict(String),
    #[error("{0}")]
    Unauthorized(String),
    #[error("Veritabanı hatası: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("Dosya sistemi hatası: {0}")]
    Io(#[from] std::io::Error),
    #[error("Veri dönüştürme hatası: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("Sistem saati UNIX zamanından önce")]
    InvalidSystemTime,
    #[error("Sayısal değer desteklenen aralığı aştı")]
    NumericOverflow,
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Validation(_) => "VALIDATION_ERROR",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Conflict(_) => "CONFLICT",
            Self::Unauthorized(_) => "UNAUTHORIZED",
            Self::Database(_) => "DATABASE_ERROR",
            Self::Io(_) => "IO_ERROR",
            Self::Serialization(_) => "SERIALIZATION_ERROR",
            Self::InvalidSystemTime => "INVALID_SYSTEM_TIME",
            Self::NumericOverflow => "NUMERIC_OVERFLOW",
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    pub code: String,
    pub message: String,
}

impl From<AppError> for CommandError {
    fn from(error: AppError) -> Self {
        let message = match &error {
            AppError::Database(_) => {
                "Veritabanı işlemi tamamlanamadı. İşlem geri alındı.".to_owned()
            }
            _ => error.to_string(),
        };

        Self {
            code: error.code().to_owned(),
            message,
        }
    }
}
