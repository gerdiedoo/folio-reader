"""Exercise the real smoke helper without importing its device-executing entrypoint."""
import ast
from pathlib import Path
import unittest


def search_fixture(initial=''):
    state={'value':initial,'typed':[],'cleared':0,'verified':[]}
    field='Search Library by title or author'
    hint='Search titles or authors'

    def tap(label):
        if label=='Clear Library search':
            state['value']='';state['cleared']+=1
        else:
            assert label in ['Search Library',field]

    def focus(label):
        assert label==field
        return {'text':state['value'] or hint,'hint':hint}

    def verify(label,expected):
        assert label==field
        assert state['value']==expected
        state['verified'].append(expected)

    def type_once(label,text):
        assert label==field
        assert state['value']=='', 'Typing must never append to a restored query'
        state['typed'].append(text);state['value']=text

    source=ast.parse(Path(__file__).with_name('smoke.py').read_text())
    helper=next(node for node in source.body if isinstance(node,ast.FunctionDef) and node.name=='search_library')
    scope={'tap':tap,'focused_field':focus,'field_text':verify,'type_text':type_once}
    exec(compile(ast.Module(body=[helper],type_ignores=[]),'smoke.py','exec'),scope)
    return scope['search_library'],state


class SavedLibrarySearchTests(unittest.TestCase):
    def test_a_restored_matching_query_is_verified_without_retyping(self):
        search,state=search_fixture('Recovery fixture')
        search('Recovery fixture')
        self.assertEqual(state['typed'],[])
        self.assertEqual(state['cleared'],0)
        self.assertEqual(state['verified'],['Recovery fixture'])

    def test_a_fresh_field_is_typed_once(self):
        search,state=search_fixture()
        search('Recovery fixture')
        self.assertEqual(state['typed'],['Recovery fixture'])
        self.assertEqual(state['cleared'],0)

    def test_a_different_saved_query_is_cleared_before_typing_once(self):
        search,state=search_fixture('Folio test fixture')
        search('Recovery fixture')
        self.assertEqual(state['cleared'],1)
        self.assertEqual(state['typed'],['Recovery fixture'])
        self.assertEqual(state['value'],'Recovery fixture')

    def test_returning_after_removal_and_restart_preserves_the_query(self):
        search,state=search_fixture()
        search('Recovery fixture')
        # The same persisted native value is presented after the app restarts.
        search,state_after_restart=search_fixture(state['value'])
        search('Recovery fixture')
        self.assertEqual(state_after_restart['value'],'Recovery fixture')
        self.assertEqual(state_after_restart['typed'],[])
