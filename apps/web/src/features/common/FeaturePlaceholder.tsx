import { Card } from '@/components/ui/Card';

interface FeaturePlaceholderProps {
  title: string;
  description: string;
  phase?: 'Phase 1' | 'Phase 2';
}

export function FeaturePlaceholder({
  title,
  description,
  phase = 'Phase 1',
}: FeaturePlaceholderProps) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">{title}</h1>
        <span className="rounded-full bg-[#EEECFF] px-3 py-1 text-xs font-medium text-[#7167F5]">
          {phase}
        </span>
      </div>
      <p className="mt-2 text-sm text-[#202033]/70">{description}</p>
    </Card>
  );
}
