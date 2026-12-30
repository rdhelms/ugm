from .result import TestResult
from .case import (addModuleCleanup, TestCase, FunctionTestCase, SkipTest, skip, skipIf, skipUnless, expectedFailure, doModuleCleanups, enterModuleContext)
from .suite import BaseTestSuite, TestSuite
def main(*a, **k): pass
def installHandler(): pass
def registerResult(r): pass
class IsolatedAsyncioTestCase(TestCase):
    def run(self, r): r.addSkip(self, 'asyncio')
