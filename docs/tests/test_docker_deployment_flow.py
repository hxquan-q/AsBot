"""Keep the beginner Docker guide portable, short, ordered and source-based."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ("zh", "en", "ja")


class DockerDeploymentFlowTests(unittest.TestCase):
    def test_all_locales_follow_one_setup_path(self):
        for locale in LOCALES:
            with self.subTest(locale=locale):
                text = (ROOT / locale / "deploy/langbot/docker.mdx").read_text()
                headings = re.findall(r"^## (\d+)\. .+$", text, re.MULTILINE)
                self.assertEqual(headings, ["1", "2", "3", "4"])
                start = "cd docker\ndocker compose up -d --build"
                self.assertEqual(text.count(start), 1)
                self.assertLess(text.index("git clone "), text.index(start))
                self.assertLess(text.index(start), text.index("http://localhost:5300"))
                self.assertLess(text.index("`/root`"), text.index("git clone "))
                self.assertIn("`/etc`", text)
                self.assertIn("`asbot`", text)
                for removed in ("rockchin/", "install.sh", "lbctl", "uvx", "docker.langbot.app", "--profile"):
                    self.assertNotIn(removed, text)

    def test_common_commands_are_editable_and_not_linux_only(self):
        for locale in LOCALES:
            with self.subTest(locale=locale):
                text = (ROOT / locale / "deploy/langbot/docker.mdx").read_text()
                for platform in ("Windows", "macOS", "Linux", "PowerShell", "Docker Desktop"):
                    self.assertIn(platform, text)
                commands = re.findall(r"```bash\n(.*?)\n```", text, re.DOTALL)
                self.assertEqual(len(commands), 2)
                self.assertTrue(commands[0].startswith("git clone "))
                self.assertEqual(commands[1], "cd docker\ndocker compose up -d --build")
                for nonportable in ("&&", "cd /opt", "export ", "sudo "):
                    self.assertNotIn(nonportable, "\n".join(commands))
                self.assertLess(text.index("<Note>"), text.index("docker compose up -d --build"))
                for target in ("usage/models/readme", "usage/platforms/readme"):
                    self.assertIn(f"/{locale}/{target}", text)


if __name__ == "__main__":
    unittest.main()
