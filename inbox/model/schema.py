"""The JSON shapes the model must answer in, and a check that an answer really has that shape."""
import json
from pathlib import Path

SCHEMAS = json.loads((Path(__file__).parent / "schemas.json").read_text(encoding="utf-8"))


class BadAnswer(ValueError):
    """The model's answer does not match the shape it was given."""


def tidy_number(value):
    """2.0 and 2 are the same amount; keep whole numbers as int."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


def check(value, schema, path="answer"):
    """Returns a cleaned copy of the answer, or raises BadAnswer. Unknown keys are dropped."""
    if "anyOf" in schema:
        for option in schema["anyOf"]:
            try:
                return check(value, option, path)
            except BadAnswer:
                pass
        raise BadAnswer(f"{path} has the wrong type")

    kinds = schema.get("type")
    kinds = kinds if isinstance(kinds, list) else [kinds]
    if value is None and "null" in kinds:
        return None
    kind = kinds[0]
    if kind == "object":
        if not isinstance(value, dict) or any(key not in value for key in schema["required"]):
            raise BadAnswer(f"{path} is not a complete object")
        return {key: check(value[key], sub, f"{path}.{key}") for key, sub in schema["properties"].items() if key in value}
    if kind == "array":
        if not isinstance(value, list):
            raise BadAnswer(f"{path} is not a list")
        return [check(item, schema["items"], f"{path}[]") for item in value]
    if kind == "string" and isinstance(value, str):
        if "enum" in schema and value not in schema["enum"]:
            raise BadAnswer(f"{path} is not one of the allowed values")
        return value
    if kind == "boolean" and isinstance(value, bool):
        return value
    if kind in ("number", "integer") and isinstance(value, (int, float)) and not isinstance(value, bool):
        number = tidy_number(value)
        if kind == "integer" and not isinstance(number, int):
            raise BadAnswer(f"{path} is not a whole number")
        if "minimum" in schema and number < schema["minimum"]:
            raise BadAnswer(f"{path} is too small")
        return number
    if kind == "null" and value is None:
        return None
    raise BadAnswer(f"{path} has the wrong type")
