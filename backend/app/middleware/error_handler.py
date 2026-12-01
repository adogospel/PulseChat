from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

# Only return field names owned by the API, since an extra field can contain secrets.
PUBLIC_FIELDS = {"username", "email", "display_name", "identifier", "password", "bio"}


async def validation_error(_request: Request, error: RequestValidationError):
    issues = []
    for issue in error.errors():
        field = issue["loc"][-1] if issue["loc"] else None
        path = (
            [field]
            if field in PUBLIC_FIELDS and issue["type"] != "extra_forbidden"
            else []
        )
        issues.append({"loc": ["body", *path], "type": issue["type"]})
    return JSONResponse(status_code=422, content={"detail": issues})
