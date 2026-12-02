"""Generate a single VAPID key in a local operator terminal."""

from base64 import urlsafe_b64encode

from cryptography.hazmat.primitives.asymmetric import ec


def main() -> None:
    private = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    value = urlsafe_b64encode(private.to_bytes(32, "big")).decode("ascii").rstrip("=")
    print(f"VAPID_PRIVATE_KEY={value}")


if __name__ == "__main__":
    main()
