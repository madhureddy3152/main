import re
from typing import Any, Dict, List, Optional, Union
import logging

logger = logging.getLogger("mapping_engine")

# Regex to safely match {{ path.to.var }} or {{ path.to.var|fallback_value }}
_TEMPLATE_PATTERN = re.compile(r"\{\{\s*([a-zA-Z0-9_\.\[\]\-]+)(?:\|([^}]+))?\s*\}\}")


def extract_json_path(data: Any, path: Optional[str], default: Any = None) -> Any:
    """
    Safely navigates nested dictionaries and lists using dot notation and bracket indexing.
    No eval or exec. Examples:
      - 'user.name'
      - 'items[0].id'
      - 'events.0.type'
      - 'metrics.cpu_utilization'
    """
    if not path or data is None:
        return default

    # Normalize brackets to dots: 'items[0].id' -> 'items.0.id'
    normalized_path = re.sub(r"\[(\d+)\]", r".\1", str(path).strip())
    # Strip leading/trailing dots or root prefixes like '$.' or 'payload.'
    if normalized_path.startswith("$."):
        normalized_path = normalized_path[2:]
    
    parts = [p for p in normalized_path.split(".") if p]
    current = data

    for part in parts:
        if current is None:
            return default

        if isinstance(current, dict):
            if part in current:
                current = current[part]
            else:
                # Case-insensitive key fallback
                part_lower = part.lower()
                matched_key = next((k for k in current.keys() if str(k).lower() == part_lower), None)
                if matched_key is not None:
                    current = current[matched_key]
                else:
                    return default
        elif isinstance(current, (list, tuple)):
            try:
                idx = int(part)
                if 0 <= idx < len(current):
                    current = current[idx]
                else:
                    return default
            except ValueError:
                return default
        else:
            return default

    return current if current is not None else default


def render_template(template_str: Optional[str], context: Dict[str, Any]) -> str:
    """
    Safely renders string templates using regex placeholder replacement.
    Supports default fallback: {{user.name|Guest}}
    """
    if not template_str:
        return ""

    def _replace_var(match: re.Match) -> str:
        var_path = match.group(1).strip()
        fallback = match.group(2).strip() if match.group(2) is not None else ""
        val = extract_json_path(context, var_path, default=None)
        if val is None:
            return fallback
        if isinstance(val, (dict, list)):
            import json
            try:
                return json.dumps(val)
            except Exception:
                return str(val)
        return str(val)

    return _TEMPLATE_PATTERN.sub(_replace_var, str(template_str))


def translate_value(raw_val: Any, value_map: Optional[Dict[str, Any]], default_val: Any = None) -> Any:
    """
    Maps an external value (e.g. 'CRITICAL', 'SEV-1', 'urgent') to an internal canonical value
    (e.g. 'P1 - Critical') using a lookup dictionary. Case-insensitive fallback supported.
    """
    if value_map is None or not isinstance(value_map, dict):
        return raw_val if raw_val is not None else default_val

    if raw_val is None:
        return default_val

    # 1. Exact match
    str_val = str(raw_val).strip()
    if str_val in value_map:
        return value_map[str_val]

    # 2. Case-insensitive match
    str_val_lower = str_val.lower()
    for k, v in value_map.items():
        if str(k).strip().lower() == str_val_lower:
            return v

    return default_val if default_val is not None else raw_val


def evaluate_condition(condition: Dict[str, Any], context: Dict[str, Any]) -> bool:
    """
    Safely evaluates conditional rules without eval or exec.
    Supported operators: equals, not_equals, contains, not_contains, in, not_in,
                         is_empty, is_not_empty, greater_than, less_than
    """
    if not condition or not isinstance(condition, dict):
        return True

    path = condition.get("path")
    operator = str(condition.get("operator", "equals")).lower().strip()
    expected_value = condition.get("value")

    actual_value = extract_json_path(context, path, default=None)

    if operator in ("is_empty", "empty"):
        return actual_value is None or actual_value == "" or actual_value == [] or actual_value == {}

    if operator in ("is_not_empty", "not_empty"):
        return not (actual_value is None or actual_value == "" or actual_value == [] or actual_value == {})

    if operator in ("equals", "==", "eq"):
        return str(actual_value).strip().lower() == str(expected_value).strip().lower()

    if operator in ("not_equals", "!=", "neq"):
        return str(actual_value).strip().lower() != str(expected_value).strip().lower()

    if operator in ("contains", "has"):
        if isinstance(actual_value, (list, tuple, set)):
            return expected_value in actual_value
        return str(expected_value).lower() in str(actual_value or "").lower()

    if operator in ("not_contains", "not_has"):
        if isinstance(actual_value, (list, tuple, set)):
            return expected_value not in actual_value
        return str(expected_value).lower() not in str(actual_value or "").lower()

    if operator in ("in", "one_of"):
        if isinstance(expected_value, (list, tuple, set)):
            expected_set = {str(x).strip().lower() for x in expected_value}
            return str(actual_value).strip().lower() in expected_set
        return False

    if operator in ("not_in", "not_one_of"):
        if isinstance(expected_value, (list, tuple, set)):
            expected_set = {str(x).strip().lower() for x in expected_value}
            return str(actual_value).strip().lower() not in expected_set
        return True

    if operator in ("greater_than", ">", "gt"):
        try:
            return float(actual_value) > float(expected_value)
        except (ValueError, TypeError):
            return False

    if operator in ("less_than", "<", "lt"):
        try:
            return float(actual_value) < float(expected_value)
        except (ValueError, TypeError):
            return False

    return False


class MappingEngine:
    """
    Application-agnostic, sandboxed transformation engine.
    Transforms arbitrary JSON payload into ITSM incident/service request attributes.
    """

    @classmethod
    def transform(
        cls,
        payload: Dict[str, Any],
        mapping_config: Optional[Dict[str, Any]],
        defaults: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        mapping_cfg = mapping_config or {}
        defaults_cfg = defaults or {}
        
        # Build evaluation context
        context = {
            **payload,
            "payload": payload,
            "headers": headers or {}
        }

        # Seed with integration level defaults
        result: Dict[str, Any] = {
            "title": "External Integration Ticket",
            "description": "Created from external integration event.",
            "category": defaults_cfg.get("default_category") or "General IT",
            "subcategory": defaults_cfg.get("default_subcategory"),
            "ticket_type": defaults_cfg.get("default_ticket_type") or "incident",
            "priority": defaults_cfg.get("default_priority") or "P4 - Low",
            "impact": defaults_cfg.get("default_impact") or "Low",
            "urgency": defaults_cfg.get("default_urgency") or "Low",
            "assignment_group_id": defaults_cfg.get("default_assignment_group_id"),
            "source": defaults_cfg.get("source_name") or "API",
            "custom_fields": {}
        }

        fields_config = mapping_cfg.get("fields")
        if not fields_config or not isinstance(fields_config, dict):
            fields_config = {
                k: v for k, v in mapping_cfg.items()
                if k not in ("conditional_rules", "custom_fields", "fields")
            }

        # Process each configured field
        for field_name, rule in fields_config.items():
            if not isinstance(rule, dict):
                # Static direct assignment or shorthand template string
                if isinstance(rule, str) and ("{{" in rule and "}}" in rule):
                    result[field_name] = render_template(rule, context)
                else:
                    result[field_name] = rule
                continue

            extracted_val = None

            # 1. Template takes highest precedence for strings
            if "template" in rule:
                extracted_val = render_template(rule["template"], context)
            
            # 2. Source JSONPath extraction (supports both 'source_path' and 'path')
            elif "source_path" in rule or "path" in rule:
                path_key = rule.get("source_path") or rule.get("path")
                raw_extracted = extract_json_path(context, path_key)
                
                # Apply value map translation if configured
                if "value_map" in rule:
                    extracted_val = translate_value(
                        raw_extracted,
                        rule["value_map"],
                        default_val=rule.get("default")
                    )
                else:
                    extracted_val = raw_extracted if raw_extracted is not None else rule.get("default")
            
            # 3. Direct default / static
            elif "default" in rule or "static_value" in rule:
                extracted_val = rule.get("static_value", rule.get("default"))

            # 4. Handle custom_fields object mapping
            if field_name == "custom_fields" and isinstance(rule, dict) and "template" not in rule and "source_path" not in rule:
                custom_dict = {}
                for cf_key, cf_rule in rule.items():
                    if isinstance(cf_rule, str):
                        custom_dict[cf_key] = render_template(cf_rule, context)
                    elif isinstance(cf_rule, dict):
                        if "template" in cf_rule:
                            custom_dict[cf_key] = render_template(cf_rule["template"], context)
                        elif "source_path" in cf_rule:
                            custom_dict[cf_key] = extract_json_path(context, cf_rule["source_path"], default=cf_rule.get("default"))
                        else:
                            custom_dict[cf_key] = cf_rule.get("default")
                    else:
                        custom_dict[cf_key] = cf_rule
                result["custom_fields"] = custom_dict
                continue

            if extracted_val is not None:
                result[field_name] = extracted_val

        # Process conditional override rules
        conditional_rules = mapping_cfg.get("conditional_rules", [])
        if isinstance(conditional_rules, list):
            for cond_item in conditional_rules:
                if not isinstance(cond_item, dict):
                    continue
                condition = cond_item.get("condition", {})
                if evaluate_condition(condition, context):
                    set_dict = cond_item.get("set", {})
                    if isinstance(set_dict, dict):
                        for k, v in set_dict.items():
                            if k == "custom_fields" and isinstance(v, dict):
                                result["custom_fields"].update(v)
                            else:
                                result[k] = v

        return result
