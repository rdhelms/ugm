# Runs `many` tests of one of CPython's test files from the one with the number `first` on, and prints of each a line that begins with
# \x01: `run` before it, and after it `ok`, `skip` or `fail` and why.
import sys, traceback, unittest
sys.modules['test.test_import'] = type(sys)('test.test_import') # (of which test_types takes one name)
sys.modules['test.test_import'].no_rerun = lambda why: lambda f: f
def say(how, test, why=''): print('\n\x01' + how, '.'.join(test.split('.')[-2:]), why.replace('\n', ' | ')[:200])
class Result(unittest.TestResult):
    def startTest(self, t): self.parts = []
    def addSuccess(self, t):
        if self.parts: say('fail', t.id(), self.parts[0])
        else: say('ok', t.id())
    def addFailure(self, t, e): say('fail', t.id(), ''.join(traceback.format_exception_only(e[1])).strip())
    addError = addFailure
    def addSubTest(self, t, part, e):
        if e is not None: self.parts.append(''.join(traceback.format_exception_only(e[1])).strip())
    def addSkip(self, t, why): say('skip', t.id(), why)
    def addExpectedFailure(self, t, e): say('ok', t.id())
    def addUnexpectedSuccess(self, t): say('fail', t.id(), 'it should fail')
unittest.begun = False
def main(name, first, many):
    __import__('test.' + name)
    m = sys.modules['test.' + name]
    tests = [(c, n) for c in list(vars(m).values()) if isinstance(c, type) and issubclass(c, unittest.TestCase) and c.__module__ == m.__name__
        for n in dir(c) if n.startswith('test') and callable(getattr(c, n))]
    if hasattr(m, 'setUpModule'): m.setUpModule()
    now = None
    unittest.begun = True
    for c, n in tests[first:first + many]:
        say('run', c.__name__ + '.' + n)
        if c is not now:
            now = c
            try: c.setUpClass()
            except unittest.SkipTest: pass
        c(n).run(Result())
    say('end', str(first + many >= len(tests)))
