// Storyboards module boundary: versioned storyboards. Approved versions are immutable.
export interface StoryboardVersionSummary {
  id: string;
  projectId: string;
  version: number;
  approved: boolean;
}
