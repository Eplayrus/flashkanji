"""Regression checks for the local audio sidecar generator (no source writes)."""
import importlib.util
import pathlib
import tempfile
import unittest
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("audio_opus", HERE / "generate-audio-opus.py")
MOD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MOD)

class AudioOpusTests(unittest.TestCase):
    def test_waveform_check_rejects_clip_and_changed_duration(self):
        src = np.full((4800,1), .9, dtype=np.float32)
        self.assertTrue(MOD.check(MOD.measure(src, src), True))
        out = np.full_like(src, 1.01)
        self.assertFalse(MOD.check(MOD.measure(src, out), True))
        self.assertFalse(MOD.check(MOD.measure(src, src[:2000]), True))

    def test_exact_reproducibility_and_quality_real_source(self):
        path = MOD.PUBLIC / "audio/kanji/n5/bulk-n5-01/10005-naga.mp3"
        original = path.read_bytes()
        src = MOD.decode(path)
        self.assertEqual(src.shape[1],1)
        with tempfile.TemporaryDirectory() as d:
            a = pathlib.Path(d) / "a.ogg"
            b = pathlib.Path(d) / "b.ogg"
            MOD.encode(src,a,48,True)
            MOD.encode(src,b,48,True)
            self.assertEqual(a.read_bytes(),b.read_bytes())
            self.assertTrue(a.read_bytes().startswith(b"OggS"))
            self.assertIn(b"OpusHead",a.read_bytes()[:256])
            decoded = MOD.decode(a)
            self.assertTrue(MOD.check(MOD.measure(src,decoded),True))
            self.assertLess(a.stat().st_size,path.stat().st_size * .9)
        self.assertEqual(original,path.read_bytes())

if __name__ == "__main__":
    unittest.main()
