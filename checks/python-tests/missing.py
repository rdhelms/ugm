# Stands in for a module that the machine does not have. Each name in it is a thing that a test file can hold, and that is false; a test that calls it
# is skipped if the module is one of CPython's own workings (its name begins with _), and fails otherwise.
import unittest
class Missing(type):
    def __new__(m, name, bases=(), body={}): return type.__new__(m, name, bases, dict(body))
    def __init__(c, name, bases=(), body={}): c.own = any([b.own for b in bases if isinstance(b, Missing)]) if bases else name[0] == '_'
    def __call__(c, *a, **k):
        if not unittest.begun: return Missing(c.__name__ + '()')
        raise (unittest.SkipTest if c.own else NotImplementedError)(c.__name__)
    def __getattr__(c, name):
        if name[:2] == '__': raise AttributeError(name)
        return Missing(c.__name__ + '.' + name)
    def __bool__(c): return False
    def __iter__(c): return iter(())
    def __lt__(c, o): return False
    __le__ = __gt__ = __ge__ = __lt__
def __getattr__(name):
    if name[:2] == '__': raise AttributeError(name)
    return Missing(__name__ + '.' + name)
