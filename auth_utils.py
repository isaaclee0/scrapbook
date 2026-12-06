"""
Authentication utilities for JWT token generation and validation
"""

import jwt
import os
import random
import secrets
import hashlib
from datetime import datetime, timedelta
from typing import Optional, Dict
from csrf import issue_csrf_token

# Load configuration from environment
JWT_SECRET_KEY = os.getenv('JWT_SECRET_KEY', 'your-secret-key-change-this')
JWT_ALGORITHM = os.getenv('JWT_ALGORITHM', 'HS256')
MAGIC_LINK_EXPIRY = int(os.getenv('MAGIC_LINK_EXPIRY', 1800))  # 30 minutes default
SESSION_EXPIRY = int(os.getenv('SESSION_EXPIRY', 2592000))  # 30 days default
OTP_EXPIRY = int(os.getenv('OTP_EXPIRY', 600))  # 10 minutes default
OTP_LENGTH = 6  # 6-digit OTP


def generate_magic_link_token(email: str) -> str:
    """
    Generate a short-lived JWT token for magic link authentication
    
    Args:
        email: User's email address
        
    Returns:
        JWT token string
    """
    payload = {
        'email': email,
        'type': 'magic_link',
        'exp': datetime.utcnow() + timedelta(seconds=MAGIC_LINK_EXPIRY),
        'iat': datetime.utcnow()
    }
    
    token = jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)
    return token


def generate_session_token(user_id: int, email: str, *, csrf_token: Optional[str] = None) -> str:
    """
    Generate a long-lived JWT token for session management
    
    Args:
        user_id: User's database ID
        email: User's email address
        
    Returns:
        JWT token string
    """
    payload = {
        'user_id': user_id,
        'email': email,
        'type': 'session',
        'exp': datetime.utcnow() + timedelta(seconds=SESSION_EXPIRY),
        'iat': datetime.utcnow()
    }
    
    if csrf_token:
        payload['csrf_token'] = csrf_token
    token = jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)
    return token


def verify_token(token: str, token_type: str = None) -> Optional[Dict]:
    """
    Verify and decode a JWT token
    
    Args:
        token: JWT token string to verify
        token_type: Expected token type ('magic_link' or 'session'), optional
        
    Returns:
        Decoded payload dict if valid, None if invalid
    """
    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        
        # Validate token type if specified
        if token_type and payload.get('type') != token_type:
            return None
            
        return payload
        
    except jwt.ExpiredSignatureError:
        print("Token has expired")
        return None
    except jwt.InvalidTokenError as e:
        print(f"Invalid token: {e}")
        return None


def is_token_expired(token: str) -> bool:
    """
    Check if a token is expired without raising an exception
    
    Args:
        token: JWT token string
        
    Returns:
        True if expired, False if still valid
    """
    try:
        jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        return False
    except jwt.ExpiredSignatureError:
        return True
    except jwt.InvalidTokenError:
        return True


def refresh_session_token(old_token: str) -> Optional[str]:
    """
    Refresh a session token if it's close to expiring
    
    Args:
        old_token: Existing session token
        
    Returns:
        New token if successfully refreshed, None if invalid
    """
    payload = verify_token(old_token, token_type='session')
    
    if not payload:
        return None

    return refresh_verified_session(payload, old_token) or old_token


def refresh_verified_session(payload: Dict, old_token: str) -> Optional[str]:
    """Refresh an already verified session payload, or return None if not due.

    Callers must first validate the signature, expiry, and session token type
    with verify_token. This allows a request to reuse that validation result.
    """
    # Check if token is within 7 days of expiring
    exp_timestamp = payload.get('exp')
    if exp_timestamp:
        exp_date = datetime.fromtimestamp(exp_timestamp)
        days_until_expiry = (exp_date - datetime.utcnow()).days
        
        # Refresh if less than 7 days until expiry
        if days_until_expiry < 7:
            return generate_session_token(payload['user_id'], payload['email'],
                                          csrf_token=issue_csrf_token(old_token, payload))
    
    return None


def generate_otp() -> str:
    """
    Generate a random 6-digit OTP
    
    Returns:
        6-digit OTP string (e.g., "123456")
    """
    return str(random.randint(100000, 999999))


def store_otp(email: str, otp: str, storage_backend=None) -> bool:
    """
    Store OTP with expiration time
    
    Args:
        email: User's email address (used as key)
        otp: The OTP code to store
        storage_backend: Redis client or database connection (optional)
        
    Returns:
        True if stored successfully, False otherwise
    """
    try:
        # Try Redis first if available
        if storage_backend and hasattr(storage_backend, 'setex'):
            # Redis storage
            key = f"otp:{email}"
            storage_backend.setex(key, OTP_EXPIRY, otp)
            return True
        else:
            # Database storage (will be handled in app.py)
            return True
    except Exception as e:
        print(f"Error storing OTP: {e}")
        return False


def verify_otp(email: str, otp: str, storage_backend=None) -> bool:
    """
    Verify an OTP code

    Args:
        email: User's email address
        otp: The OTP code to verify
        storage_backend: Redis client or database connection (optional)

    Returns:
        True if OTP is valid, False otherwise
    """
    try:
        # Try Redis first if available
        if storage_backend and hasattr(storage_backend, 'get'):
            # Redis storage
            key = f"otp:{email}"
            stored_otp = storage_backend.get(key)
            if stored_otp and stored_otp == otp:
                # Delete OTP after successful verification (one-time use)
                storage_backend.delete(key)
                return True
            return False
        else:
            # Database storage (will be handled in app.py)
            return False
    except Exception as e:
        print(f"Error verifying OTP: {e}")
        return False


API_TOKEN_PREFIX = 'sp_pat_'


def generate_api_token() -> str:
    """Generate a new personal access token (plaintext, shown to the user once)."""
    return API_TOKEN_PREFIX + secrets.token_urlsafe(32)


def hash_api_token(token: str) -> str:
    """SHA-256 hex digest of a token, for storage/lookup. Never store the plaintext."""
    return hashlib.sha256(token.encode()).hexdigest()
