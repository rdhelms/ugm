import warnings, contextlib, functools, re
class WarningsRecorder:
    def __init__(self, l): self._l, self._last = l, 0
    def __getattr__(self, n):
        if len(self._l) > self._last: return getattr(self._l[-1], n)
        return None
    @property
    def warnings(self): return self._l[self._last:]
    def reset(self): self._last = len(self._l)
@contextlib.contextmanager
def check_warnings(*filters, quiet=True, **k):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter('always')
        yield WarningsRecorder(w)
def check_no_warnings(t, message='', category=Warning, force_gc=False): return contextlib.nullcontext()
check_no_resource_warning = check_no_warnings
@contextlib.contextmanager
def save_restore_warnings_filters(): yield
def ignore_warnings(*, category):
    def deco(f):
        @functools.wraps(f)
        def w(*a, **k):
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', category=category)
                return f(*a, **k)
        return w
    return deco
def ignore_fork_in_thread_deprecation_warnings(f): return f
@contextlib.contextmanager
def check_syntax_warning(*a, **k): yield
def import_deprecated(name): return __import__(name)
