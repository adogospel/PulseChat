class RegistrationConflict(Exception):
    pass


class InvalidCredentials(Exception):
    pass


class InvalidSession(Exception):
    pass


class ConversationUnavailable(Exception):
    pass


class InvalidPeer(Exception):
    pass


class ContactRestricted(Exception):
    pass


class IdempotencyConflict(Exception):
    pass


class InvalidReadCursor(Exception):
    pass


class InvalidReplyTarget(Exception):
    pass


class SessionInactive(Exception):
    pass


class ConversationReadOnly(Exception):
    pass
