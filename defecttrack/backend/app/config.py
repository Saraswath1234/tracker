from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment-level configuration. Business rules live in the database (application_settings)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "DefectTrack"
    database_url: str = "postgresql+psycopg://defecttrack:defecttrack@localhost:5432/defecttrack"

    jwt_secret: str = "dev-secret-change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480

    cors_origins: str = "http://localhost:5173"

    upload_dir: str = "uploads"
    max_upload_mb: int = 10

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "defecttrack@example.com"
    smtp_use_tls: bool = True

    ai_enabled: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
