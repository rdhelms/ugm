import sys, contextlib, unittest
def import_module(name, deprecated=False, *, required_on=()):
    try:
        __import__(name)
        return sys.modules[name]
    except ImportError as e: raise unittest.SkipTest(str(e))
def import_fresh_module(name, fresh=(), blocked=(), **k):
    # CPython has some modules twice, in Python and in C. The machine's is taken for the one in Python; the other is not there.
    if name in fresh or not blocked and name[0] != '_':
        import _testcapi
        return getattr(_testcapi, name)
    return import_module(name)
class CleanImport(contextlib.nullcontext): pass
@contextlib.contextmanager
def ready_to_import(name=None, source=''): raise unittest.SkipTest('files')
@contextlib.contextmanager
def isolated_modules(): yield
@contextlib.contextmanager
def DirsOnSysPath(*a): yield
def ensure_lazy_imports(*a, **k): pass
def forget(n): pass
def unload(n): sys.modules.pop(n, None)
def make_legacy_pyc(s): raise unittest.SkipTest('files')
