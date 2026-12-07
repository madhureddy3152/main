from pydantic_settings import BaseSettings
from pydantic import field_validator
from typing import Optional, List, Union, Any
import json

class Settings(BaseSettings):
    PROJECT_NAME: str = "Enterprise ITSM Platform"
    API_V1_STR: str = "/api/v1"
    BACKEND_CORS_ORIGINS: Union[List[str], str] = []

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Any) -> List[str]:
        if isinstance(v, list):
            return [str(item).strip() for item in v if item]
        if isinstance(v, str):
            v_str = v.strip()
            if not v_str:
                return []
            if v_str.startswith("["):
                try:
                    parsed = json.loads(v_str)
                    if isinstance(parsed, list):
                        return [str(item).strip() for item in parsed if item]
                except Exception:
                    cleaned = v_str.strip("[]'\"").replace('"', '').replace("'", "")
                    return [i.strip() for i in cleaned.split(",") if i.strip()]
            return [i.strip() for i in v_str.split(",") if i.strip()]
        return []
    
    # Database Configuration (Environment Driven)
    DB_HOST: Optional[str] = None
    DB_PORT: int = 5432
    DB_USER: Optional[str] = None
    DB_PASSWORD: Optional[str] = None
    DB_NAME: Optional[str] = None
    DB_SSL: Optional[str] = None
    DATABASE_URI: Optional[str] = None
    POSTGRES_SERVER: Optional[str] = "localhost"
    POSTGRES_USER: Optional[str] = "postgres"
    POSTGRES_PASSWORD: Optional[str] = None
    POSTGRES_DB: Optional[str] = "itsm"

    # Database Connection Pool Settings
    DB_POOL_SIZE: int = 20
    DB_MAX_OVERFLOW: int = 30
    DB_POOL_TIMEOUT: int = 30
    DB_POOL_RECYCLE: int = 1800

    # Security & Scaloz Workspace SSO (Environment Driven)
    SECRET_KEY: str = "404E635266556A586E3272357538782F413F4428472B4B6250655368566D5970"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7 # 7 days
    DEFAULT_TEMP_PASSWORD: str = "DYNAMIC"

    # Scaloz Workspace SSO Configuration
    SCALOZ_WORKSPACE_URL: Optional[str] = None
    SCALOZ_SSO_SECRET: str = "404E635266556A586E3272357538782F413F4428472B4B6250655368566D5970"
    SCALOZ_SSO_ISSUER: str = "scaloz-iam"
    SCALOZ_SSO_AUDIENCE: str = "scaloz-api"
    SCALOZ_SSO_JWKS_URL: Optional[str] = None
    SCALOZ_SSO_PUBLIC_KEY: Optional[str] = None
    SCALOZ_PRODUCT_ID: Optional[str] = "itsm"

    # Scaloz Workspace Reverse Provisioning Configuration
    WORKSPACE_API_URL: Optional[str] = None
    WORKSPACE_SYSTEM_JWT: Optional[str] = None
    WORKSPACE_JWT_SECRET: str = "404E635266556A586E3272357538782F413F4428472B4B6250655368566D5970"
    WORKSPACE_TENANT_CODE: Optional[str] = ""
    WORKSPACE_JWT_ALGORITHM: str = "HS256"
    WORKSPACE_PRODUCT_CODE: str = "itsm"
    SUPER_ADMIN_DB_NAME: str = "scaloz_super_admin"
    WORKSPACE_SSO_ISSUER: str = "scaloz-iam"
    WORKSPACE_SSO_AUDIENCE: str = "scaloz-api"

    # Scaloz Workspace / Super Admin Dedicated Database Configuration
    SUPER_ADMIN_DB_HOST: Optional[str] = None
    SUPER_ADMIN_DB_PORT: int = 5432
    SUPER_ADMIN_DB_USER: Optional[str] = None
    SUPER_ADMIN_DB_PASSWORD: Optional[str] = None
    SUPER_ADMIN_DB_DATABASE: Optional[str] = None
    SUPER_ADMIN_DB_SSL: Optional[str] = None

    # SMTP Email Configuration (Environment Driven)
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USER: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_PASS: Optional[str] = None
    SMTP_FROM: Optional[str] = None
    EMAILS_FROM_EMAIL: Optional[str] = None
    EMAILS_FROM_NAME: str = "Enterprise ITSM Service Desk"
    
    # Portal, Backend & Webhook URLs (Environment Driven)
    FRONTEND_URL: Optional[str] = None
    PORTAL_URL: Optional[str] = None
    BACKEND_URL: Optional[str] = None
    API_URL: Optional[str] = None

    # Multi-Tenant URL Architecture
    # Base domain for wildcard subdomain routing e.g. "opsiq.scaloz.com"
    # xevyte.opsiq.scaloz.com → MSP slug = "xevyte"
    OPSIQ_BASE_DOMAIN: str = "opsiq.scaloz.com"

    # MSP Organization & Admin Seeding (Environment Driven)
    MSP_NAME: str = "MSP Service Provider"
    MSP_CODE: str = "MSP"
    MSP_DOMAIN: str = "example.com"
    MSP_SLUG: Optional[str] = None  # auto-derived from MSP_CODE.lower() if not set
    ADMIN_EMAIL: Optional[str] = None
    ADMIN_PASSWORD: Optional[str] = None
    ADMIN_NAME: Optional[str] = None

    # Super Admin (Platform-level) Seeding
    SUPER_ADMIN_EMAIL: Optional[str] = None
    SUPER_ADMIN_PASSWORD: Optional[str] = None
    SUPER_ADMIN_NAME: str = "Platform Super Admin"
    
    class Config:
        env_file = (".env", "backend/.env")
        extra = "ignore"
        
    def get_database_url(self) -> str:
        if self.DATABASE_URI:
            return self.DATABASE_URI
        
        user = self.DB_USER or self.POSTGRES_USER or "postgres"
        password = self.DB_PASSWORD or self.POSTGRES_PASSWORD or ""
        host = self.DB_HOST or self.POSTGRES_SERVER or "db"
        port = self.DB_PORT or 5432
        db_name = self.DB_NAME or self.POSTGRES_DB or "postgres"
        
        ssl_param = "?sslmode=require" if (self.DB_SSL and self.DB_SSL.lower() in ("true", "require", "1")) else ""
        return f"postgresql+psycopg2://{user}:{password}@{host}:{port}/{db_name}{ssl_param}"

    @property
    def portal_base_url(self) -> str:
        return (self.FRONTEND_URL or self.PORTAL_URL or "").rstrip("/")

    def get_effective_portal_url(self) -> str:
        return self.portal_base_url

    @property
    def effective_backend_url(self) -> str:
        # If BACKEND_URL or API_URL is explicitly set to a non-localhost URL, use it
        if self.BACKEND_URL and not self.BACKEND_URL.startswith("http://localhost") and not self.BACKEND_URL.startswith("http://127.0.0.1"):
            return self.BACKEND_URL.rstrip("/")
        if self.API_URL and not self.API_URL.startswith("http://localhost") and not self.API_URL.startswith("http://127.0.0.1"):
            return self.API_URL.rstrip("/")
        if self.PORTAL_URL and not self.PORTAL_URL.startswith("http://localhost") and not self.PORTAL_URL.startswith("http://127.0.0.1"):
            return self.PORTAL_URL.rstrip("/")
        if self.FRONTEND_URL and not self.FRONTEND_URL.startswith("http://localhost") and not self.FRONTEND_URL.startswith("http://127.0.0.1"):
            return self.FRONTEND_URL.rstrip("/")
        
        return (self.BACKEND_URL or self.API_URL or self.PORTAL_URL or self.FRONTEND_URL or "http://localhost:8000").rstrip("/")

    @property
    def effective_smtp_password(self) -> Optional[str]:
        return self.SMTP_PASSWORD or self.SMTP_PASS

    @property
    def effective_from_email(self) -> str:
        return self.EMAILS_FROM_EMAIL or self.SMTP_FROM or self.SMTP_USER or ""

settings = Settings()
