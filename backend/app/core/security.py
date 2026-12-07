from datetime import datetime, timedelta
from typing import Any, Union, Optional, Dict
from jose import jwt
from passlib.context import CryptContext
from app.core.config import settings
import bcrypt
if not hasattr(bcrypt, "__about__"):
    class BcryptAbout:
        __version__ = getattr(bcrypt, "__version__", "4.0.0")
    bcrypt.__about__ = BcryptAbout()

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def create_access_token(
    subject: Union[str, Any],
    expires_delta: Optional[timedelta] = None,
    extra_claims: Optional[Dict[str, Any]] = None
) -> str:
    """
    Create a JWT access token.
    extra_claims: optional dict of additional claims to embed (msp_id, customer_id, role, etc.)
    The JWT is always signed server-side; claims are not trusted from the client.
    """
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    to_encode: Dict[str, Any] = {"exp": expire, "sub": str(subject)}
    if extra_claims:
        to_encode.update(extra_claims)
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)

def generate_temporary_password(length: int = 10) -> str:
    """
    Generates a secure, dynamic temporary password every time.
    If DEFAULT_TEMP_PASSWORD in .env is set to a static password (e.g. Welcome123!), it uses that.
    If DEFAULT_TEMP_PASSWORD is 'DYNAMIC' or empty, it generates a unique random password every time.
    """
    import secrets
    import string
    import os
    env_pass = os.getenv("DEFAULT_TEMP_PASSWORD")
    config_pass = env_pass if (env_pass is not None and env_pass.strip()) else getattr(settings, "DEFAULT_TEMP_PASSWORD", "DYNAMIC")
    if config_pass and config_pass.strip() and config_pass.strip().upper() != "DYNAMIC":
        return config_pass.strip()

    uppercase = secrets.choice(string.ascii_uppercase)
    lowercase = secrets.choice(string.ascii_lowercase)
    digit = secrets.choice(string.digits)
    special = secrets.choice("!@#$")

    all_chars = string.ascii_letters + string.digits
    remaining = "".join(secrets.choice(all_chars) for _ in range(max(4, length - 4)))

    raw_list = list(uppercase + lowercase + digit + special + remaining)
    secrets.SystemRandom().shuffle(raw_list)
    return "Tmp#" + "".join(raw_list[:8]) + "!"
