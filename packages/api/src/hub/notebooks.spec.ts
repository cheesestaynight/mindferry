import { groupNotebooks, notebookAsk, notebookDetail, notesInNotebook } from './notebooks';
const notes = [
  { id: '1', title: 'Smart Care watch', category: 'Smart Care', source: 'muse', createdAt: '2026-12-01', text: 'The Smart Care watch measures temperature, blood pressure, heart rate and respiratory rate for elderly users at home. Fall detection alerts the family quickly.' },
  { id: '2', title: 'Robot Lite', category: 'Smart Care', source: 'agent-ops', createdAt: '2026-12-02', text: 'Robot Lite is a companion robot for elderly users with a turning head and voice reminders for medicine. The pilot runs in ten households in Vietnam.' },
  { id: '3', title: 'Hermes result', category: 'Smart Care', source: 'hermes', status: 'proposed' as const, createdAt: '2026-12-03', text: 'Hermes finished a task about the watch battery and proposes this note for review before it joins the notebook.' },
  { id: '4', title: 'Kit pricing', category: 'Boetha & MindFerry', source: 'muse', createdAt: '2026-12-04', text: 'Complex automation kits cost thirty nine dollars with installed setup priced separately for small local service businesses.' },
];
describe('notebooks', () => {
  it('groups by topic and excludes proposed agent notes', () => {
    const books = groupNotebooks(notes);
    expect(books[0]).toMatchObject({ topic: 'Smart Care', noteCount: 2 });
    expect(notesInNotebook(notes, 'Smart Care').map((n) => n.id)).toEqual(['1', '2']);
  });
  it('answers scoped with citations, honest empty on no match', () => {
    const rows = notesInNotebook(notes, 'Smart Care');
    const hit = notebookAsk(rows, 'What does the watch measure?');
    expect(hit.grounded).toBe(true); expect(hit.citations[0].noteId).toBe('1');
    expect(notebookAsk(rows, 'quantum chromodynamics lattice')).toMatchObject({ grounded: false, answer: '' });
  });
  it('detail has summary, mind map and audio script', () => {
    const d = notebookDetail('Smart Care', notes);
    expect(d.summary).toContain('[1]'); expect(d.mindMap.children?.length).toBeGreaterThan(0);
    expect(d.audio.lines.length).toBeGreaterThan(2); expect(d.audio.estimatedSeconds).toBeGreaterThan(0);
  });
});
