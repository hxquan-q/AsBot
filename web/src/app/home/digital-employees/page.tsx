import { Navigate, useSearchParams } from 'react-router-dom';
import DigitalEmployeeList from './DigitalEmployeeList';
import DigitalEmployeeDetail from './DigitalEmployeeDetail';

export default function DigitalEmployeesPage() {
  const [searchParams] = useSearchParams();
  const id = searchParams.get('id');
  // `?id=new` is how the other pages link to creating one.
  if (id === 'new')
    return <Navigate to="/home/digital-employees?action=create" replace />;
  return id ? (
    <DigitalEmployeeDetail key={id} id={id} />
  ) : (
    <DigitalEmployeeList />
  );
}
