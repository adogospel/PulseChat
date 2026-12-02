from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import EmailStr, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", hide_input_in_errors=True
    )

    APP_NAME: str = "PulseChat"
    APP_VERSION: str = "1.2.0"
    ENVIRONMENT: Literal["development", "test", "production"] = "development"
    DATABASE_URL: SecretStr | None = None
    POSTGRES_DB: str | None = None
    POSTGRES_USER: str | None = None
    POSTGRES_PASSWORD: SecretStr | None = None
    POSTGRES_HOST: str = "localhost"
    JWT_SECRET_KEY: SecretStr
    JWT_ALGORITHM: Literal["HS256"] = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: Annotated[int, Field(gt=0)] = 15
    REFRESH_TOKEN_EXPIRE_DAYS: Annotated[int, Field(gt=0)] = 7
    FRONTEND_ORIGIN: str = "http://localhost:5173"
    TURNSTILE_MODE: Literal["live", "development"] = "live"
    TURNSTILE_SECRET_KEY: SecretStr | None = None
    TURNSTILE_SITE_KEY: str | None = None
    TURNSTILE_HOSTNAME: str | None = None
    IDENTITY_LIMIT: Annotated[int, Field(gt=0)] = 5
    REQUEST_LIMIT: Annotated[int, Field(gt=0)] = 5
    REPORT_LIMIT: Annotated[int, Field(gt=0)] = 5
    SEARCH_LIMIT: Annotated[int, Field(gt=0)] = 20
    MESSAGE_LIMIT: Annotated[int, Field(gt=0)] = 20
    SOCKET_LIMIT: Annotated[int, Field(gt=0)] = 5
    STAFF_TOTP_KEY: SecretStr | None = None
    SUPPORT_EMAIL: EmailStr | None = None
    VAPID_PRIVATE_KEY: SecretStr | None = None
    VAPID_SUBJECT: str = ""

    @field_validator("SUPPORT_EMAIL", mode="before")
    @classmethod
    def normalize_support_email(cls, value):
        return value or None

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_signing_key(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value().encode()) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 bytes")
        return value

    @model_validator(mode="after")
    def validate_configuration(self):
        self.database_url()
        origin = urlsplit(self.FRONTEND_ORIGIN)
        if (
            origin.scheme not in {"http", "https"}
            or not origin.hostname
            or origin.username is not None
            or self.FRONTEND_ORIGIN != f"{origin.scheme}://{origin.netloc}"
        ):
            raise ValueError("FRONTEND_ORIGIN must be a canonical HTTP(S) origin")
        if self.ENVIRONMENT == "production" and origin.scheme != "https":
            raise ValueError("Production requires an HTTPS frontend origin")
        return self

    def database_url(self) -> URL:
        if self.DATABASE_URL:
            try:
                url = make_url(self.DATABASE_URL.get_secret_value())
            except (ArgumentError, TypeError, ValueError):
                raise ValueError("Invalid DATABASE_URL") from None
            if url.drivername != "postgresql+asyncpg":
                raise ValueError("DATABASE_URL must use postgresql+asyncpg")
            return url
        if not (self.POSTGRES_DB and self.POSTGRES_USER and self.POSTGRES_PASSWORD):
            raise ValueError("Configure DATABASE_URL or the PostgreSQL credentials")
        return URL.create(
            "postgresql+asyncpg",
            username=self.POSTGRES_USER,
            password=self.POSTGRES_PASSWORD.get_secret_value(),
            host=self.POSTGRES_HOST,
            database=self.POSTGRES_DB,
        )


settings = Settings()
