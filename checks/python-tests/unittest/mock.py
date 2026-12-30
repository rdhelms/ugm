import unittest
class _Patch:
    def object(self, *a, **k): return unittest.skip('unittest.mock is left out')
    __call__ = dict = object
class Mock:
    def __init__(self, *a, **k): raise unittest.SkipTest("unittest.mock is left out")
MagicMock = Mock
patch = _Patch()
