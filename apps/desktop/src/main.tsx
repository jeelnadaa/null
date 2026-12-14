import { createRoot } from 'react-dom/client';
import App from './App';
import Ear from './screens/Ear';
import './styles/base.css';
import './styles/app.css';

createRoot(document.getElementById('root')!).render(location.hash === '#/ear' ? <Ear /> : <App />);
