"""Validate the localized telemetry settings examples."""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
LOCALES = ("en", "zh", "ja")


class TelemetryPolicyTest(unittest.TestCase):
    def test_settings_examples_share_defaults_and_boolean_opt_in(self):
        expected = {
            "execution_trace": "all",
            "execution_trace_sample": "20",
            "telemetry_flush_seconds": "180",
        }
        for locale in LOCALES:
            settings = (ROOT / locale / "deploy/settings.mdx").read_text(encoding="utf-8")
            with self.subTest(locale=locale):
                blocks = re.findall(r"```yaml\n(.*?)\n```", settings, re.S)
                self.assertIn("space:\n  disable_telemetry: false", blocks)
                sampling = [block for block in blocks if "execution_trace:" in block]
                self.assertEqual(len(sampling), 1)
                fields = dict(re.findall(r"^  (\w+):\s*(\S+)", sampling[0], re.M))
                self.assertEqual(fields, expected)
                for literal in ("SPACE__DISABLE_TELEMETRY", "plugin.runtime_ops.enabled", "`space.enabled: true`"):
                    self.assertIn(literal, settings)

    def test_space_switch_is_documented_off_by_default(self):
        for locale in LOCALES:
            settings = (ROOT / locale / "deploy/settings.mdx").read_text(encoding="utf-8")
            with self.subTest(locale=locale):
                full = re.findall(r"```yaml\n(.*?)\n```", settings, re.S)[0]
                self.assertIn("space:\n    # ", full)
                self.assertIn("    enabled: false\n", full)
                self.assertIn("SPACE__ENABLED=true", settings)


if __name__ == "__main__":
    unittest.main()
