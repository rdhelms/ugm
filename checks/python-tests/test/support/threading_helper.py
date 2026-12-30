import unittest, contextlib
def requires_working_threading(*, module=False):
    if module: raise unittest.SkipTest('threads')
    return unittest.skip('threads')
def reap_threads(f): return f
can_start_thread = False
def threading_setup(): return ()
def threading_cleanup(*a): pass
def join_thread(t, timeout=None): t.join()
def start_threads(*a, **k): raise unittest.SkipTest('threads')
def wait_threads_exit(timeout=None): return contextlib.nullcontext()
class catch_threading_exception(contextlib.nullcontext): pass
def run_concurrently(*a, **k): raise unittest.SkipTest('threads')
