# What CPython's test files ask of test.support, as far as it makes sense on the machine.
import contextlib, functools, sys, unittest, io, gc, os, time
class _both(contextlib.nullcontext):
    def __call__(self, f): return f
verbose = 0
use_resources = None
MISSING_C_DOCSTRINGS = True
HAVE_DOCSTRINGS = False
Py_DEBUG = Py_GIL_DISABLED = False
is_jython = is_android = is_apple = is_wasi = is_emscripten = is_wasm32 = is_s390x = is_apple_mobile = False
has_fork_support = has_subprocess_support = has_socket_support = has_strftime_extensions = False
max_memuse = 0
SHORT_TIMEOUT = LONG_TIMEOUT = INTERNET_TIMEOUT = LOOPBACK_TIMEOUT = 30.0
SMALLEST = float.fromhex('0x0.0000000000001p-1022') if False else 5e-324
class Error(Exception): pass
class TestFailed(Error): pass
class ResourceDenied(unittest.SkipTest): pass
class _Any:
    def __eq__(self, o): return True
    def __ge__(self, o): return True
    def __gt__(self, o): return True
    def __lt__(self, o): return False
    def __le__(self, o): return False
class _Smallest:
    def __eq__(self, o): return self is o
    def __lt__(self, o): return True
    def __le__(self, o): return True
    def __gt__(self, o): return False
    def __ge__(self, o): return self is o
class _Largest(_Smallest):
    def __lt__(self, o): return False
    def __le__(self, o): return self is o
    def __gt__(self, o): return self is not o
    def __ge__(self, o): return True
SMALLEST, LARGEST = _Smallest(), _Largest()
class _AlwaysEq:
    def __eq__(self, o): return True
    def __ne__(self, o): return False
class _NeverEq:
    def __eq__(self, o): return False
    def __ne__(self, o): return True
    def __hash__(self): return 1
ALWAYS_EQ, NEVER_EQ = _AlwaysEq(), _NeverEq()
FAIL = float('nan')
def _none(f): return f
def cpython_only(f): return unittest.skip('of CPython\'s own workings')(f)
def impl_detail(msg=None, **k): return unittest.skip('of CPython\'s own workings')
def check_impl_detail(**k): return False
def refcount_test(f): return cpython_only(f)
no_tracing = _none
def requires_IEEE_754(f): return f
def requires_docstrings(f): return unittest.skip('docstrings')(f)
def requires_subprocess(): return unittest.skip('processes')
def requires_fork(): return unittest.skip('processes')
def requires_working_socket(module=False): return unittest.skip('sockets')
def requires_limited_api(f): return unittest.skip('C')(f)
def requires_specialization(f): return cpython_only(f)
def requires_gil_enabled(m=''): return _none
def requires_resource(name): return unittest.skip('takes long')
def requires(name, msg=None): raise ResourceDenied(name)
def is_resource_enabled(name): return False
def bigmemtest(*a, **k): return unittest.skip('needs much memory')
def bigaddrspacetest(f): return unittest.skip('needs much memory')(f)
def skip_if_buggy_ucrt_strfptime(f): return f
def skip_if_sanitizer(*a, **k): return _none
def check_sanitizer(**k): return False
def skip_emscripten_stack_overflow(): return _none
def skip_wasi_stack_overflow(): return _none
def anticipate_failure(c): return unittest.expectedFailure if c else _none
def thread_unsafe(x): return x if callable(x) else _none
def run_with_locale(*a): return unittest.skip('locales')
def run_with_locales(*a): return unittest.skip('locales')
def run_with_tz(tz): return unittest.skip('time zones')
def suppress_immortalization(x=True): return _both()
def force_not_colorized(f): return f
force_not_colorized_test_class = force_not_colorized
def reset_code(f): return f
def gc_collect(): pass
@contextlib.contextmanager
def disable_gc(): yield
def set_recursion_limit(n): return _both()
def infinite_recursion(n=None): return _both()
def get_c_recursion_limit(): return 10000
def exceeds_recursion_limit(): return 100000
def get_pagesize(): return 4096
def adjust_int_max_str_digits(n): return _both()
def flush_std_streams(): pass
def calcobjsize(x): return 0
calcvobjsize = calcobjsize
def check_sizeof(t, o, n): t.skipTest('sizes')
def late_deletion(x): pass
@contextlib.contextmanager
def captured_output(name):
    old = getattr(sys, name)
    setattr(sys, name, io.StringIO())
    try: yield getattr(sys, name)
    finally: setattr(sys, name, old)
def captured_stdout(): return captured_output('stdout')
def captured_stderr(): return captured_output('stderr')
def captured_stdin(): return captured_output('stdin')
@contextlib.contextmanager
def swap_attr(o, n, v):
    here = hasattr(o, n)
    old = getattr(o, n, None)
    setattr(o, n, v)
    try: yield old
    finally:
        if here: setattr(o, n, old)
        else: delattr(o, n)
@contextlib.contextmanager
def swap_item(o, n, v):
    here = n in o
    old = o.get(n)
    o[n] = v
    try: yield old
    finally:
        if here: o[n] = old
        else: del o[n]
class catch_unraisable_exception:
    unraisable = None
    def __enter__(self): return self
    def __exit__(self, *a): pass
def check_syntax_error(t, statement, errtext='', *, lineno=None, offset=None):
    with t.assertRaisesRegex(SyntaxError, errtext): compile(statement, '<test string>', 'exec')
def findfile(name, subdir=None): return 'test/' + (subdir + '/' if subdir else '') + name
def python_is_optimized(): return False
def check__all__(t, module, *a, **k): t.skipTest('__all__')
def check_free_after_iterating(t, *a, **k): t.skipTest('of CPython\'s own workings')
def check_disallow_instantiation(t, *a, **k): t.skipTest('of CPython\'s own workings')
def run_code(code, extra_names=None):
    ns = dict(extra_names or {})
    exec(code, ns)
    return ns
def patch(t, o, n, v):
    old = getattr(o, n)
    t.addCleanup(setattr, o, n, old)
    setattr(o, n, v)
def import_module(n):
    import importlib
    return __import__(n)
class Matcher: pass
def subTests(names, values, /, *, _do_cleanups=False):
    single = isinstance(names, str) and ',' not in names
    if isinstance(names, str): names = [x.strip() for x in names.split(',')]
    def deco(f):
        @functools.wraps(f)
        def w(self, /, *a, **k):
            for v in values:
                if single: v = v,
                q = dict(zip(names, v))
                with self.subTest(**q): f(self, *a, **k, **q)
        return w
    return deco
def __getattr__(n):
    if n.startswith(('skip', 'requires', 'cpython_only', 'no_tracing', 'bigmem', 'run_with')) or n == 'cpython_only':
        return lambda *a, **k: unittest.skip('of CPython') (a[0]) if a and callable(a[0]) else unittest.skip('of CPython')
    raise AttributeError(f'test.support has no {n} here')
class SuppressCrashReport:
    def __enter__(self): return self
    def __exit__(self, *a): pass

MAX_Py_ssize_t = 9223372036854775807
NHASHBITS = 64
HAVE_PY_DOCSTRINGS = HAVE_DOCSTRINGS = True
Py_TRACE_REFS = False
def linked_to_musl(): return False
class CPUStopwatch:
    seconds = 0
    def __enter__(self): return self
    def __exit__(self, *a): pass
def get_c_recursion_limit(): return 1000
def exceeds_recursion_limit(): return 100000
class BrokenIter:
    def __init__(self, *a, **k): raise unittest.SkipTest('BrokenIter')
REPO_ROOT = TEST_HOME_DIR = ''
_1G, _2G, _4G = 1 << 30, 2 << 30, 4 << 30
MS_WINDOWS = False
unix_shell = darwin_malloc_err_warning = None
def sortdict(d): return '{' + ', '.join('%r: %r' % x for x in sorted(d.items())) + '}'
def maybe_get_event_loop_policy(): return None
def iter_builtin_types(): return iter([t for t in vars(__import__('builtins')).values() if isinstance(t, type)])
def reap_children(): pass
def iter_slot_wrappers(c): return ((n, True) for n in vars(c) if n[:2] == '__')
def without_optimizer(f): return f
def gc_threshold(*a): return _both()
