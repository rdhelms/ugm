import os, contextlib, unittest
TESTFN = TESTFN_ASCII = '/tmp_test'
TESTFN_UNICODE = TESTFN_NONASCII = TESTFN_UNDECODABLE = TESTFN_UNENCODABLE = None
FS_NONASCII = ''
SAVEDCWD = '/'
class FakePath:
    def __init__(self, path): self.path = path
    def __repr__(self): return f'<FakePath {self.path!r}>'
    def __fspath__(self):
        if isinstance(self.path, BaseException) or isinstance(self.path, type) and issubclass(self.path, BaseException): raise self.path
        return self.path
class EnvironmentVarGuard:
    def __init__(self): self._was = dict(os.environ)
    def __enter__(self): return self
    def __exit__(self, *a):
        os.environ.clear()
        os.environ.update(self._was)
    def __getitem__(self, k): return os.environ[k]
    def __setitem__(self, k, v): os.environ[k] = v
    def __delitem__(self, k): os.environ.pop(k, None)
    def set(self, k, v): self[k] = v
    def unset(self, *names):
        for k in names: del self[k]
def unlink(p):
    try: os.unlink(p)
    except OSError: pass
def rmtree(p):
    import shutil
    shutil.rmtree(p, ignore_errors=True)
def rmdir(p):
    try: os.rmdir(p)
    except OSError: pass
def create_empty_file(p): open(p, 'wb').close()
@contextlib.contextmanager
def temp_dir(path=None, quiet=False):
    p = path or '/tmp_dir'
    os.makedirs(p, exist_ok=True)
    try: yield p
    finally: rmtree(p)
@contextlib.contextmanager
def temp_cwd(name='tempcwd', quiet=False):
    with temp_dir() as p: yield p
def can_symlink(): return False
def skip_unless_symlink(f): return unittest.skip('links')(f)
skip_if_dac_override = skip_unless_dac_override = skip_unless_working_chmod = skip_unless_xattr = skip_unless_hardlink = skip_unless_symlink
def fd_count(): return 0
def save_mode(p): return contextlib.nullcontext()
class FSMetaClass: pass
def fs_is_case_insensitive(d): return False
