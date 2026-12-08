import { useSearchParams } from 'react-router-dom';
import DigitalEmployeeList from './DigitalEmployeeList';
import DigitalEmployeeDetail from './DigitalEmployeeDetail';

export default function DigitalEmployeesPage() {
  const [searchParams] = useSearchParams();
  const id = searchParams.get('id');
  return id ? (
    <DigitalEmployeeDetail key={id} id={id} />
  ) : (
    <DigitalEmployeeList />
  );
}
