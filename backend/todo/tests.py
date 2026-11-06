from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from .models import MAX_DEPTH, Project, Tag, Task


class Base(APITestCase):
    def setUp(self):
        self.project = Project.objects.create(name='Home')

    def make(self, title='t', **data):
        payload = {'title': title, **data}
        if 'parent' not in payload:
            payload.setdefault('project', self.project.id)
        res = self.client.post('/api/todo/tasks/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data


class ProjectTests(Base):
    def test_stats(self):
        past = (timezone.now() - timedelta(days=1)).isoformat()
        a = self.make('a', deadline=past)
        self.make('b', parent=a['id'], is_completed=True)
        self.make('c')
        res = self.client.get(f'/api/todo/projects/{self.project.id}/')
        self.assertEqual(res.data['total_count'], 3)
        self.assertEqual(res.data['completed_count'], 1)
        self.assertEqual(res.data['pending_count'], 2)
        self.assertEqual(res.data['overdue_count'], 1)

    def test_archived_filter_and_reorder(self):
        other = Project.objects.create(name='Work', position=1)
        Project.objects.create(name='Old', is_archived=True, position=2)
        names = [p['name'] for p in self.client.get('/api/todo/projects/').data]
        self.assertEqual(names, ['Home', 'Work'])
        self.assertEqual(len(self.client.get('/api/todo/projects/?archived=true').data), 1)
        res = self.client.post('/api/todo/projects/reorder/', {'ids': [other.id, self.project.id]}, format='json')
        self.assertEqual(res.status_code, 204)
        names = [p['name'] for p in self.client.get('/api/todo/projects/').data]
        self.assertEqual(names, ['Work', 'Home'])

    def test_create_gets_color_and_last_position(self):
        res = self.client.post('/api/todo/projects/', {'name': ' New ', 'emoji': '🏠'}, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data['name'], 'New')
        self.assertRegex(res.data['color'], r'^#[0-9a-f]{6}$')
        self.assertEqual(res.data['position'], 1)


class TaskTreeTests(Base):
    def test_depth_limit(self):
        parent = None
        for level in range(1, MAX_DEPTH + 1):
            parent = self.make(f'l{level}', **({'parent': parent['id']} if parent else {}))
            self.assertEqual(parent['depth'], level)
        res = self.client.post('/api/todo/tasks/', {'title': 'too deep', 'parent': parent['id']}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_child_inherits_project_and_ancestors(self):
        a = self.make('a')
        b = self.make('b', parent=a['id'])
        c = self.make('c', parent=b['id'])
        self.assertEqual(c['project'], self.project.id)
        self.assertEqual([x['title'] for x in c['ancestors']], ['a', 'b'])

    def test_progress_counts_direct_children_only(self):
        a = self.make('a')
        b = self.make('b', parent=a['id'], is_completed=True)
        self.make('c', parent=a['id'])
        self.make('d', parent=b['id'])
        res = self.client.get(f'/api/todo/tasks/{a["id"]}/')
        self.assertEqual((res.data['child_count'], res.data['child_done_count']), (2, 1))

    def test_completing_parent_leaves_children(self):
        a = self.make('a')
        b = self.make('b', parent=a['id'])
        res = self.client.patch(f'/api/todo/tasks/{a["id"]}/', {'is_completed': True}, format='json')
        self.assertTrue(res.data['is_completed'])
        self.assertIsNotNone(res.data['completed_at'])
        self.assertFalse(Task.objects.get(id=b['id']).is_completed)
        res = self.client.patch(f'/api/todo/tasks/{a["id"]}/', {'is_completed': False}, format='json')
        self.assertIsNone(res.data['completed_at'])

    def test_delete_cascades_subtree(self):
        a = self.make('a')
        b = self.make('b', parent=a['id'])
        self.make('c', parent=b['id'])
        self.client.delete(f'/api/todo/tasks/{a["id"]}/')
        self.assertEqual(Task.objects.count(), 0)

    def test_list_children_and_root(self):
        a = self.make('a')
        self.make('b', parent=a['id'])
        self.make('c')
        root = self.client.get(f'/api/todo/tasks/?project={self.project.id}&parent=root').data
        self.assertEqual([t['title'] for t in root], ['a', 'c'])
        kids = self.client.get(f'/api/todo/tasks/?parent={a["id"]}').data
        self.assertEqual([t['title'] for t in kids], ['b'])

    def test_patch_cannot_change_parent(self):
        a = self.make('a')
        b = self.make('b')
        res = self.client.patch(f'/api/todo/tasks/{b["id"]}/', {'parent': a['id']}, format='json')
        self.assertEqual(res.status_code, 400)


class MoveTests(Base):
    def test_move_updates_subtree(self):
        other = Project.objects.create(name='Work')
        a = self.make('a')
        b = self.make('b', parent=a['id'])
        c = self.make('c', parent=b['id'])
        target = self.client.post('/api/todo/tasks/', {'title': 'x', 'project': other.id}, format='json').data
        res = self.client.post(f'/api/todo/tasks/{b["id"]}/move/', {'parent': target['id']}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        moved_c = Task.objects.get(id=c['id'])
        self.assertEqual((moved_c.project_id, moved_c.depth), (other.id, 3))
        res = self.client.post(f'/api/todo/tasks/{b["id"]}/move/', {'parent': None, 'project': self.project.id}, format='json')
        self.assertEqual(res.data['depth'], 1)
        self.assertEqual(Task.objects.get(id=c['id']).depth, 2)

    def test_move_into_own_subtree_refused(self):
        a = self.make('a')
        b = self.make('b', parent=a['id'])
        res = self.client.post(f'/api/todo/tasks/{a["id"]}/move/', {'parent': b['id']}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_move_respects_depth_limit(self):
        chain = None
        for level in range(1, MAX_DEPTH + 1):
            chain = self.make(f'l{level}', **({'parent': chain['id']} if chain else {}))
        a = self.make('a')
        self.make('b', parent=a['id'])
        deep_parent = Task.objects.get(depth=MAX_DEPTH - 1)
        res = self.client.post(f'/api/todo/tasks/{a["id"]}/move/', {'parent': deep_parent.id}, format='json')
        self.assertEqual(res.status_code, 400)


class ReorderTests(Base):
    def test_reorder_subset_keeps_hidden_slots(self):
        a, b, c = self.make('a'), self.make('b', is_completed=True), self.make('c')
        res = self.client.post('/api/todo/tasks/reorder/', {'ids': [c['id'], a['id']]}, format='json')
        self.assertEqual(res.status_code, 204)
        root = self.client.get(f'/api/todo/tasks/?project={self.project.id}&parent=root').data
        self.assertEqual([t['title'] for t in root], ['c', 'b', 'a'])
        self.assertEqual(b['position'], 1)

    def test_reorder_rejects_non_siblings(self):
        a = self.make('a')
        b = self.make('b', parent=a['id'])
        res = self.client.post('/api/todo/tasks/reorder/', {'ids': [a['id'], b['id']]}, format='json')
        self.assertEqual(res.status_code, 400)


class TagTests(Base):
    def test_tags_auto_created_case_insensitive(self):
        Tag.objects.create(name='Home', color='#000000')
        t = self.make('a', tag_names=['home', '@errand', 'errand'])
        self.assertEqual(sorted(x['name'] for x in t['tags']), ['Home', 'errand'])
        self.assertEqual(Tag.objects.count(), 2)
        res = self.client.get('/api/todo/tags/')
        counts = {x['name']: x['task_count'] for x in res.data}
        self.assertEqual(counts, {'errand': 1, 'Home': 1})

    def test_tag_filter_and_rename_clash(self):
        t = self.make('a', tag_names=['x'])
        self.make('b')
        tag = Tag.objects.get(name='x')
        res = self.client.get(f'/api/todo/tasks/?tag={tag.id}')
        self.assertEqual([r['id'] for r in res.data], [t['id']])
        Tag.objects.create(name='y')
        res = self.client.patch(f'/api/todo/tags/{tag.id}/', {'name': 'Y'}, format='json')
        self.assertEqual(res.status_code, 400)


class FilterViewTests(Base):
    def test_today_and_upcoming_windows(self):
        now = timezone.now()
        overdue = self.make('overdue', deadline=(now - timedelta(days=2)).isoformat())
        soon = self.make('soon', deadline=(now + timedelta(hours=1)).isoformat())
        later = self.make('later', deadline=(now + timedelta(days=5)).isoformat())
        self.make('done', deadline=(now - timedelta(days=1)).isoformat(), is_completed=True)
        self.make('none')
        archived = Project.objects.create(name='Arch', is_archived=True)
        self.client.post('/api/todo/tasks/', {'title': 'hidden', 'project': archived.id, 'deadline': now.isoformat()}, format='json')

        before = (now + timedelta(days=1)).isoformat()
        res = self.client.get('/api/todo/tasks/', {'completed': 'false', 'deadline_before': before})
        self.assertEqual([t['id'] for t in res.data], [overdue['id'], soon['id']])

        res = self.client.get('/api/todo/tasks/', {
            'completed': 'false',
            'deadline_after': now.isoformat(),
            'deadline_before': (now + timedelta(days=7)).isoformat(),
        })
        self.assertEqual([t['id'] for t in res.data], [soon['id'], later['id']])

    def test_search(self):
        self.make('Buy milk', description='**2 liters**')
        self.make('Call mom')
        self.assertEqual(len(self.client.get('/api/todo/tasks/', {'q': 'liters'}).data), 1)
