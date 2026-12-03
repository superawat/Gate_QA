import { describe, expect, test } from 'vitest';
import { collectQuestionAliasUids, resolveQuestionAliasGroup } from './gaProgressAlias';

describe('gaProgressAlias', () => {
  const crossStreamQuestion = {
    question_uid: 'go:447020',
    is_ga_overlay: true,
    group_key: '2024|shared-ga-stem',
    source_track: 'cse',
    alias_uids: ['go:447020', 'da:2024:s1:ga:q1', 'ec:2024:s1:ga:q1', 'pp:ec:2024:q56'],
    alias_streams: {
      'go:447020': 'both',
      'da:2024:s1:ga:q1': 'da',
      'ec:2024:s1:ga:q1': 'standard',
      'pp:ec:2024:q56': 'standard',
    },
    legacy_uid: 'pp:ec:2024:q56',
  };

  test('collects unique canonical, legacy, and alias UIDs in deterministic order', () => {
    const uids = collectQuestionAliasUids('da:2024:s1:ga:q1', (uid) =>
      uid === 'da:2024:s1:ga:q1' ? crossStreamQuestion : null
    );
    expect(uids).toEqual([
      'go:447020',
      'pp:ec:2024:q56',
      'da:2024:s1:ga:q1',
      'ec:2024:s1:ga:q1',
    ]);
  });

  test('resolves canonical stream and per-alias stream ownership including "both" targets', () => {
    const group = resolveQuestionAliasGroup('da:2024:s1:ga:q1', {
      lookupQuestion: (uid) => (uid === 'da:2024:s1:ga:q1' ? crossStreamQuestion : null),
    });

    expect(group).not.toBeNull();
    expect(group?.canonicalUid).toBe('go:447020');
    expect(group?.canonicalStream).toBe('standard');
    expect(group?.targets).toEqual([
      { uid: 'go:447020', stream: 'both' },
      { uid: 'pp:ec:2024:q56', stream: 'standard' },
      { uid: 'da:2024:s1:ga:q1', stream: 'da' },
      { uid: 'ec:2024:s1:ga:q1', stream: 'standard' },
    ]);
  });

  test('routes standalone ISRO, DA, and APT UIDs to their dedicated streams without leaking', () => {
    expect(resolveQuestionAliasGroup('isro:cs:2020:q1')?.canonicalStream).toBe('isro');
    expect(resolveQuestionAliasGroup('da:2024:q9')?.canonicalStream).toBe('da');
    expect(resolveQuestionAliasGroup('APT-ENG-0010')?.canonicalStream).toBe('aptitude');
  });
});

