import type { CourseraCurriculumImportModule } from './courseraCurriculum.ts';

export interface KnownCourseraCourseSnapshot {
  readonly courseKey: string;
  readonly courseUrl: string;
  readonly sourceType: 'snapshot';
  readonly snapshotVersion: string;
  readonly title: string;
  readonly instructor: string;
  readonly description: string;
  readonly verifiedAt: string;
  readonly estimatedTotalMinutes: number;
  readonly modules: readonly CourseraCurriculumImportModule[];
  readonly lessonCount: number;
}

/**
 * A versioned, manually verified snapshot of Coursera's publicly displayed
 * syllabus for the one course currently supported by the ME companion.
 *
 * This is intentionally data-only: ME does not scrape Coursera, call private
 * endpoints, or read authenticated course pages. Other courses require an
 * authorized Coursera integration or a learner-provided outline export.
 */
const DLAI_AGENTIC_AI_SNAPSHOT: KnownCourseraCourseSnapshot = {
  courseKey: 'coursera:/learn/dlai-agentic-ai',
  courseUrl: 'https://www.coursera.org/learn/dlai-agentic-ai',
  sourceType: 'snapshot',
  snapshotVersion: '2026-12-15',
  title: 'Agentic AI',
  instructor: 'Andrew Ng',
  description: 'Build agentic AI workflows with reflection, tool use, planning and multi-agent patterns; connect LLMs to external tools and evaluate reliable systems.',
  verifiedAt: '2026-12-15',
  estimatedTotalMinutes: 1384,
  modules: [
    {
      title: 'Introduction to Agentic Workflows',
      lessons: [
        { title: 'Welcome!', lessonType: 'video', estimatedMinutes: 2, externalUrl: null },
        { title: 'What is agentic AI?', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Degrees of autonomy', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Benefits of agentic AI', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Agentic AI applications', lessonType: 'video', estimatedMinutes: 8, externalUrl: null },
        { title: 'Task decomposition: Identifying the steps in a workflow', lessonType: 'video', estimatedMinutes: 9, externalUrl: null },
        { title: 'Evaluating agentic AI (evals)', lessonType: 'video', estimatedMinutes: 6, externalUrl: null },
        { title: 'Agentic design patterns', lessonType: 'video', estimatedMinutes: 7, externalUrl: null },
        { title: '🧩 Optional: Set up your local environment for the ungraded labs', lessonType: 'reading', estimatedMinutes: 10, externalUrl: null },
        { title: 'Join the DeepLearning.AI Forum to ask questions, get support, or share amazing ideas!', lessonType: 'reading', estimatedMinutes: 10, externalUrl: null },
        { title: 'Module 1 quiz', lessonType: 'quiz', estimatedMinutes: 30, externalUrl: null },
        { title: 'Try the Research Agent', lessonType: 'other', estimatedMinutes: 60, externalUrl: null },
      ],
    },
    {
      title: 'Reflection Design Pattern',
      lessons: [
        { title: 'Reflection to improve outputs of a task', lessonType: 'video', estimatedMinutes: 4, externalUrl: null },
        { title: 'Why not just direct generation?', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Chart generation workflow', lessonType: 'video', estimatedMinutes: 4, externalUrl: null },
        { title: 'Evaluating the impact of reflection', lessonType: 'video', estimatedMinutes: 8, externalUrl: null },
        { title: 'Using external feedback', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Module 2 quiz', lessonType: 'quiz', estimatedMinutes: 30, externalUrl: null },
        { title: 'M2 Graded Lab', lessonType: 'assignment', estimatedMinutes: 180, externalUrl: null },
        { title: 'Chart Generation', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
        { title: 'Ungraded Lab: Improving SQL Generation with Reflection', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
      ],
    },
    {
      title: 'Tool use',
      lessons: [
        { title: 'What are tools?', lessonType: 'video', estimatedMinutes: 6, externalUrl: null },
        { title: 'Creating a tool', lessonType: 'video', estimatedMinutes: 6, externalUrl: null },
        { title: 'Tool syntax', lessonType: 'video', estimatedMinutes: 6, externalUrl: null },
        { title: 'Code execution', lessonType: 'video', estimatedMinutes: 6, externalUrl: null },
        { title: 'MCP', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Module 3 quiz', lessonType: 'quiz', estimatedMinutes: 30, externalUrl: null },
        { title: 'M3 Graded Lab', lessonType: 'assignment', estimatedMinutes: 180, externalUrl: null },
        { title: 'Ungraded Lab: Turning functions into tools', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
        { title: 'Ungraded Lab: Email Assistant Workflow', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
      ],
    },
    {
      title: 'Practical Tips for Building Agentic AI',
      lessons: [
        { title: 'Evaluations (evals)', lessonType: 'video', estimatedMinutes: 15, externalUrl: null },
        { title: 'Error analysis and prioritizing next steps', lessonType: 'video', estimatedMinutes: 9, externalUrl: null },
        { title: 'More error analysis examples', lessonType: 'video', estimatedMinutes: 5, externalUrl: null },
        { title: 'Component-level evaluations', lessonType: 'video', estimatedMinutes: 3, externalUrl: null },
        { title: 'How to address problems you identify', lessonType: 'video', estimatedMinutes: 10, externalUrl: null },
        { title: 'Latency, cost optimization', lessonType: 'video', estimatedMinutes: 4, externalUrl: null },
        { title: 'Development process summary', lessonType: 'video', estimatedMinutes: 4, externalUrl: null },
        { title: 'Module 4 quiz', lessonType: 'quiz', estimatedMinutes: 30, externalUrl: null },
        { title: 'Adding a component-level eval to the research workflow', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
      ],
    },
    {
      title: 'Patterns for Highly Autonomous Agents',
      lessons: [
        { title: 'Planning workflows', lessonType: 'video', estimatedMinutes: 7, externalUrl: null },
        { title: 'Creating and executing LLM plans', lessonType: 'video', estimatedMinutes: 3, externalUrl: null },
        { title: 'Planning with code execution', lessonType: 'video', estimatedMinutes: 7, externalUrl: null },
        { title: 'Multi-agentic workflows', lessonType: 'video', estimatedMinutes: 9, externalUrl: null },
        { title: 'Communication patterns for multi-agent systems', lessonType: 'video', estimatedMinutes: 4, externalUrl: null },
        { title: 'Conclusion', lessonType: 'video', estimatedMinutes: 2, externalUrl: null },
        { title: 'Acknowledgments', lessonType: 'reading', estimatedMinutes: 10, externalUrl: null },
        { title: 'Module 5 quiz', lessonType: 'quiz', estimatedMinutes: 30, externalUrl: null },
        { title: 'M5 Graded Assignment - Agentic Workflows', lessonType: 'assignment', estimatedMinutes: 180, externalUrl: null },
        { title: 'Customer Service Agent', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
        { title: 'Market Research Team', lessonType: 'lab', estimatedMinutes: 60, externalUrl: null },
      ],
    },
  ],
  lessonCount: 50,
};

export function getKnownCourseraCourseSnapshot(
  normalizedCourseKey: string
): KnownCourseraCourseSnapshot | null {
  return normalizedCourseKey.trim().toLowerCase() === DLAI_AGENTIC_AI_SNAPSHOT.courseKey
    ? DLAI_AGENTIC_AI_SNAPSHOT
    : null;
}
