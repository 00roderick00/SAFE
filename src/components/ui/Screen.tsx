import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export function ScreenHeader({
  title,
  backTo,
  backLabel = 'Back',
  action,
}: {
  title: string;
  backTo?: string;
  backLabel?: string;
  action?: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <header className="ds-header tactical-header">
      {backTo ? (
        <button className="icon-button" onClick={() => navigate(backTo)} aria-label={backLabel}>
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
      ) : <span />}
      <h1>{title}</h1>
      {action ?? <span style={{ width: 48 }} />}
    </header>
  );
}
