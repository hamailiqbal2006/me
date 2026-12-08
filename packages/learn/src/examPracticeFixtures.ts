import type { ExamCoverageSnapshot, WatchedTranscriptExcerpt } from '@me/contracts';

// Original, synthetic teaching material for developer QA only. These are
// simulated completed lessons, not transcripts of actual YouTube videos.
const SEARCH_FACTS = [
  'Breadth-first search explores all nodes at one depth before proceeding deeper.',
  'Depth-first search explores a branch as far as possible before backtracking.',
  'Uniform-cost search selects the frontier node with the lowest accumulated path cost.',
  'Greedy best-first search selects nodes using only estimated remaining goal distance.',
  'A-star search uses accumulated path cost plus estimated remaining goal cost.',
  'Bidirectional search uses two frontiers advancing from the start and goal toward each other.',
  'Iterative deepening search uses repeated depth-limited exploration with progressively larger limits.',
  'Depth-limited search prevents expansion beyond a specified maximum tree depth.',
  'Beam search uses a bounded collection of promising nodes at each depth.',
  'Hill climbing selects a neighboring state that improves the objective value.',
  'Simulated annealing allows occasional worse moves to escape local optima during optimization.',
  'Minimax search determines optimal actions against an opponent assumed to play optimally.',
  'Alpha-beta pruning prevents exploration of branches that cannot change the minimax decision.',
  'Expectimax search uses probability-weighted outcomes at chance nodes in decision trees.',
  'Monte Carlo tree search uses repeated simulated trajectories to estimate promising decisions.',
  'Backtracking search discards partial assignments that violate constraints before exploring alternatives.',
  'Forward checking removes incompatible values from unassigned neighboring variable domains.',
  'Arc consistency requires each remaining domain value to have support in a neighboring domain.',
  'Constraint propagation reduces variable domains by repeatedly applying restrictions implied by constraints.',
  'Minimum remaining values selects the unassigned variable with the fewest legal values.',
  'Degree heuristic selects variables that constrain the largest number of remaining variables.',
  'Least constraining value prioritizes assignments that remove the fewest choices from neighboring domains.',
  'Dijkstra algorithm determines shortest paths from one source when edge weights are nonnegative.',
  'Bellman Ford algorithm allows shortest path computation with negative edges but no reachable negative cycles.',
  'Floyd Warshall algorithm determines shortest path distances between every pair of vertices.',
  'Topological sorting algorithm produces an ordering respecting directed dependencies in an acyclic graph.',
  'Kruskal algorithm produces a minimum spanning tree by adding inexpensive edges without cycles.',
  'Prim algorithm produces a minimum spanning tree by growing a connected set of vertices.',
  'Binary search requires sorted input and repeatedly halves the remaining search range.',
  'Linear search compares the target with elements sequentially until finding a match.',
  'Merge sort algorithm merges sorted subarrays after recursively dividing the input.',
  'Quicksort algorithm uses partitioning around a pivot to arrange values recursively.',
  'Heap sort algorithm uses a priority heap to repeatedly extract an extremal element.',
  'Insertion sort algorithm maintains a sorted prefix by inserting each subsequent element.',
  'Selection sort algorithm selects the smallest remaining element for the next sorted position.',
  'Counting sort algorithm uses integer frequency counts instead of pairwise element comparisons.',
  'Radix sort algorithm uses stable sorting of successive digits or character positions.',
  'Bucket sort algorithm uses value ranges to distribute items before sorting individual groups.',
  'Jump search uses fixed-size forward jumps followed by sequential inspection of a candidate block.',
  'Interpolation search uses estimated target position based on the distribution of sorted numeric values.',
  'IDA star search uses iterative thresholds on estimated total path cost.',
  'Branch and bound search prevents exploration when a bound cannot improve the incumbent solution.',
] as const;
const PYTHON_FACTS = [
  'Python list is an ordered mutable collection that supports indexed element access.',
  'Python tuple is an ordered immutable collection of object references.',
  'Python dictionary stores associations between unique hashable keys and corresponding values.',
  'Python set stores distinct hashable elements without maintaining a positional sequence.',
  'Python frozenset is an immutable collection of distinct hashable elements.',
  'Python string is an immutable sequence of Unicode text characters.',
  'Python bytes is an immutable sequence of integers representing binary data.',
  'Python bytearray is a mutable sequence of integer byte values.',
  'Python range is a compact immutable representation of an arithmetic integer sequence.',
  'Python integer is a whole-number type with arbitrary precision subject to available memory.',
  'Python float is a binary floating point type used for approximate real-number arithmetic.',
  'Python complex is a numeric type containing real and imaginary floating point components.',
  'Python Boolean is a logical type representing two truth values.',
  'Python generator produces values lazily while preserving suspended execution state between iterations.',
  'Python iterator produces successive items until its underlying sequence or stream is exhausted.',
  'Python decorator allows wrapping a callable to extend behavior without editing its definition.',
  'Python context manager ensures resource setup and cleanup around a managed execution block.',
  'Python exception handler allows recovery from raised errors matching a specified exception type.',
  'Python finally clause ensures cleanup code runs whether or not an exception is raised.',
  'Python lambda is an anonymous function expression restricted to one expression body.',
  'Python module is a file or loadable unit containing reusable definitions and statements.',
  'Python package is a module structure that can contain importable submodules.',
  'Python class defines a type that groups attributes and methods into reusable objects.',
  'Python instance is a concrete object created from a particular class.',
  'Python static method is a method that receives neither an implicit instance nor class argument.',
  'Python class method is a method that receives the class as its first implicit argument.',
  'Python property allows method-based attribute access through ordinary attribute syntax.',
  'Python virtual environment isolates project dependencies from other interpreter environments.',
  'Python pip is a package installer for managing Python distributions and dependencies.',
  'Python assert statement raises an assertion error when a tested condition evaluates false.',
  'Python enumerate produces pairs containing an index and an item from an iterable.',
  'Python zip produces tuples combining corresponding elements from multiple iterables.',
  'Python filter produces items whose supplied predicate evaluates to a true value.',
  'Python map produces transformed values by applying a callable to iterable elements.',
  'Python sorted produces a new ordered list from the supplied iterable.',
  'Python reversed produces an iterator traversing a reversible sequence in reverse order.',
  'Python len determines the number of items in a sized collection.',
  'Python sum produces the total obtained by adding numeric items to a starting value.',
  'Python any determines whether at least one iterable element evaluates to true.',
  'Python all determines whether every iterable element evaluates to true.',
  'Python open produces a file object for reading or writing an external file.',
  'Python isinstance determines whether an object belongs to a specified type or its subclasses.',
  'Python getattr determines an attribute value using its name supplied at runtime.',
  'Python repr produces a developer-oriented string representation of an object.',
  'Python abs produces the nonnegative magnitude of a numeric value.',
  'Python round produces a numeric value rounded to a specified precision.',
  'Python break statement prevents further execution of the current innermost loop.',
  'Python continue statement allows execution to proceed to the next loop iteration.',
  'Python nonlocal statement allows assignment to bindings in an enclosing function scope.',
  'Python global statement allows assignment to bindings in the module namespace.',
] as const;

export const EXAM_PRACTICE_LESSONS = [
  { id: 'search', title: 'AI — Search & Algorithms', facts: SEARCH_FACTS },
  { id: 'python', title: 'Python — Core Programming', facts: PYTHON_FACTS },
] as const;

export type ExamPracticeLessonId = typeof EXAM_PRACTICE_LESSONS[number]['id'];

export function buildExamPracticeFixture(id: ExamPracticeLessonId, nowUtc = new Date().toISOString()) {
  const lesson = EXAM_PRACTICE_LESSONS.find((item) => item.id === id);
  if (!lesson) throw new Error('Unknown exam practice lesson.');
  const sourceVideoId = 'qa-source-' + id;
  const videoId = 'qa-synthetic-' + id;
  const excerpts: WatchedTranscriptExcerpt[] = lesson.facts.map((text, i) => ({
    entryId: 'qa-cue-' + id + '-' + i, sourceVideoId, videoId,
    startSec: i * 30, endSec: i * 30 + 25, text,
  }));
  const watchedLinearIntervals = [{ startSec: 0, endSec: 1800 }];
  const snapshot: ExamCoverageSnapshot = {
    id: 'qa-snapshot-' + id, sessionId: 'qa-session-' + id, courseId: 'qa-course-' + id,
    snapshotHash: 'qa-lesson-v1-' + id, civilDateLocal: nowUtc.slice(0, 10),
    cursorStartSec: 0, cursorEndSec: 1800, uniqueWatchedSec: 1800, skippedSec: 0,
    watchedIntervalsJson: JSON.stringify(watchedLinearIntervals), skippedIntervalsJson: '[]',
    groundedExcerptCount: excerpts.length,
    totalGroundedWords: lesson.facts.join(' ').split(/\\s+/).length,
    availabilityStatus: 'verified_transcript_available', createdAtUtc: nowUtc,
  };
  return { lesson, snapshot, excerpts, watchedLinearIntervals, skippedLinearIntervals: [],
    videoLinearStartBySourceId: new Map([[sourceVideoId, 0]]) };
}
