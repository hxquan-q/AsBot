import { Navigate, useSearchParams } from 'react-router-dom';
import MCPDetailContent from './MCPDetailContent';

export default function MCPPage() {
  const [searchParams] = useSearchParams();
  const detailId = searchParams.get('id');

  if (detailId) {
    return <MCPDetailContent key={detailId} id={detailId} />;
  }

  // MCP servers are listed with the other installed extensions.
  return <Navigate to="/home/extensions" replace />;
}
