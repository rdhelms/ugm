import unittest
def assert_python_ok(*a, **k): raise unittest.SkipTest('processes')
assert_python_failure = run_python_until_end = spawn_python = kill_python = make_script = make_pkg = run_test_script = assert_python_ok
def interpreter_requires_environment(): return True
