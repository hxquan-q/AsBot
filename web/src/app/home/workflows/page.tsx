import { Navigate, useSearchParams } from 'react-router-dom';
import WorkflowDetailContent from './WorkflowDetailContent';

export default function WorkflowPage() {
  const [searchParams] = useSearchParams();
  const detailId = searchParams.get('id');

  if (detailId) {
    return <WorkflowDetailContent id={detailId} />;
  }

  // Workflows are listed with the other processors.
  return <Navigate to="/home/agents" replace />;
}
