"""Exercise release assembly with a fake GitHub CLI, without network access."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "publish-release.sh"
VERSION = json.loads(
    (SCRIPT.parents[1] / "src-tauri/tauri.conf.json").read_text(encoding="utf-8")
)["version"]


@unittest.skipIf(os.name == "nt", "The publication job runs on Linux.")
class PublishReleaseTests(unittest.TestCase):
    def run_publish(self, missing="", failing="", tag="preview-test-1", signed=False):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            log = root / "calls.jsonl"
            cli = root / "gh"
            cli.write_text(
                f"#!{sys.executable}\n"
                "import json, os, pathlib, sys\n"
                "args = sys.argv[1:]\n"
                "with open(os.environ['TEST_GH_LOG'], 'a') as log:\n"
                "    log.write(json.dumps(args) + '\\n')\n"
                "if args[:2] == ['run', 'download']:\n"
                "    name = args[args.index('--name') + 1]\n"
                "    path = pathlib.Path(args[args.index('--dir') + 1])\n"
                "    if name == os.environ.get('TEST_FAILING'):\n"
                "        sys.exit(1)\n"
                "    path.mkdir(parents=True, exist_ok=True)\n"
                "    names = {'kresus-linux-deb': 'Kresus.deb', "
                "'kresus-windows-msi': 'Kresus.msi', "
                "'kresus-windows-nsis': 'Kresus-setup.exe', "
                "'kresus-windows-signed-msi': 'Kresus.msi', "
                "'kresus-windows-signed-nsis': 'Kresus-setup.exe', "
                "'kresus-macos-dmg': 'Kresus_universal.dmg'}\n"
                "    if name != os.environ.get('TEST_MISSING'):\n"
                "        (path / names[name]).write_text('installer')\n",
                encoding="utf-8",
            )
            cli.chmod(0o755)
            env = {
                **os.environ,
                "PATH": f"{root}{os.pathsep}{os.environ['PATH']}",
                "GITHUB_RUN_ID": "42",
                "GH_REPO": "kissifrot/kresus",
                "RELEASE_TAG": tag,
                "WINDOWS_SIGNED": str(signed).lower(),
                "TEST_GH_LOG": str(log),
                "TEST_MISSING": missing,
                "TEST_FAILING": failing,
            }
            result = subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True)
            calls = []
            if log.exists():
                calls = [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines()]
            return result, calls

    def test_publishes_all_four_installers_as_a_prerelease(self):
        result, calls = self.run_publish()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(calls), 5)
        self.assertTrue(all(call[:3] == ["run", "download", "42"] for call in calls[:-1]))
        release = calls[-1]
        self.assertEqual(release[:3], ["release", "create", "preview-test-1"])
        self.assertEqual([Path(path).name for path in release[3:7]], [
            "Kresus.deb", "Kresus.msi", "Kresus-setup.exe", "Kresus_universal.dmg"
        ])
        self.assertIn("--prerelease", release)
        self.assertIn("--verify-tag", release)
        self.assertIn("--latest=false", release)
        notes = release[release.index("--notes") + 1]
        self.assertIn("sans signature", notes)
        self.assertIn("/tree/preview-test-1", notes)

    def test_prepares_stable_release_as_a_draft(self):
        tag = f"v{VERSION}"
        result, calls = self.run_publish(tag=tag)
        self.assertEqual(result.returncode, 0, result.stderr)
        release = calls[-1]
        self.assertEqual(release[:3], ["release", "create", tag])
        self.assertEqual(len(release[3:7]), 4)
        self.assertIn("--draft", release)
        self.assertIn("--verify-tag", release)
        self.assertIn("--generate-notes", release)
        self.assertNotIn("--prerelease", release)
        notes = release[release.index("--notes") + 1]
        self.assertIn("sans signature", notes)

    def test_only_stable_releases_credit_signpath_when_enabled(self):
        for tag in (f"v{VERSION}", "preview-test-1"):
            with self.subTest(tag=tag):
                result, calls = self.run_publish(tag=tag, signed=True)
                self.assertEqual(result.returncode, 0, result.stderr)
                release = calls[-1]
                notes = release[release.index("--notes") + 1]
                is_stable = tag == f"v{VERSION}"
                self.assertEqual("certificate by SignPath Foundation" in notes, is_stable)
                self.assertEqual("sans signature" in notes, not is_stable)
                prefix = "kresus-windows-signed" if is_stable else "kresus-windows"
                self.assertEqual([call[4] for call in calls[1:3]], [f"{prefix}-msi", f"{prefix}-nsis"])

    def test_signed_stable_release_requires_signed_artifacts(self):
        result, calls = self.run_publish(failing="kresus-windows-signed-nsis", tag=f"v{VERSION}", signed=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any(call[:2] == ["release", "create"] for call in calls))

    def test_rejects_invalid_or_mismatched_stable_tags(self):
        major, minor, patch = VERSION.split(".")
        mismatched = f"v{major}.{minor}.{int(patch) + 1}"
        for tag in (f"v{VERSION}-rc.1", mismatched):
            with self.subTest(tag=tag):
                result, calls = self.run_publish(tag=tag)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])

    def test_does_not_publish_if_an_installer_is_missing(self):
        result, calls = self.run_publish("kresus-macos-dmg")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Expected exactly one", result.stderr)
        self.assertFalse(any(call[:2] == ["release", "create"] for call in calls))

    def test_does_not_publish_if_download_fails(self):
        result, calls = self.run_publish(failing="kresus-windows-msi")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any(call[:2] == ["release", "create"] for call in calls))


if __name__ == "__main__":
    unittest.main()
