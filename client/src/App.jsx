import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './AppContext';
import Layout from './components/Layout';
import { Loader } from './components/TopBar';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import TransactionForm from './pages/TransactionForm';
import Loans from './pages/Loans';
import LoanForm from './pages/LoanForm';
import LoanDetail from './pages/LoanDetail';
import Projects from './pages/Projects';
import ProjectDetail from './pages/ProjectDetail';
import Parties from './pages/Parties';
import Categories from './pages/Categories';
import Reports from './pages/Reports';
import W1Dashboard from './pages/W1Dashboard';
import Letters from './pages/Letters';
import LetterForm from './pages/LetterForm';
import PrintLetter from './pages/PrintLetter';
import Locker from './pages/Locker';
import OpeningBalances from './pages/OpeningBalances';
import Liabilities from './pages/Liabilities';
import CashFlow from './pages/CashFlow';
import Telecalling from './pages/Telecalling';
import TelecallLead from './pages/TelecallLead';
import Users from './pages/Users';
import Settings from './pages/Settings';
import Services from './pages/Services';
import JobCards from './pages/JobCards';
import JobCardForm from './pages/JobCardForm';
import JobCardDetail from './pages/JobCardDetail';
import Consultations from './pages/Consultations';
import ConsultSession from './pages/ConsultSession';
import ConsultDisplay from './pages/ConsultDisplay';
import Invoices from './pages/Invoices';
import InvoiceForm from './pages/InvoiceForm';
import InvoiceDetail from './pages/InvoiceDetail';
import PrintPage from './pages/PrintPage';
import Inventory from './pages/Inventory';
import PrintTable from './pages/PrintTable';
import PartyStatement from './pages/PartyStatement';
import PrintSalarySlip from './pages/PrintSalarySlip';
import StaffSalaryPage from './pages/StaffSalaryPage';
import ItemDetail from './pages/ItemDetail';
import Purchases from './pages/Purchases';
import PurchaseForm from './pages/PurchaseForm';
import PurchaseDetail from './pages/PurchaseDetail';
import Receivables from './pages/Receivables';
import Staff from './pages/Staff';
import StaffDetail from './pages/StaffDetail';
import Attendance from './pages/Attendance';
import LeaveRequests from './pages/LeaveRequests';
import StaffLocations from './pages/StaffLocations';
import Assets from './pages/Assets';
import Capital from './pages/Capital';
import Reconcile from './pages/Reconcile';
import Payroll from './pages/Payroll';
import Quotes from './pages/Quotes';
import ImportTransactions from './pages/ImportTransactions';
import Reminders from './pages/Reminders';
import GstReport, { GstPrint } from './pages/GstReport';
import Shareholders from './pages/Shareholders';
import ShareholderDetail from './pages/ShareholderDetail';
import DocMakerEditor, { DocMakerList } from './pages/DocMaker';
import QuoteForm from './pages/QuoteForm';
import QuoteDetail from './pages/QuoteDetail';
import StaffApp from './staff/StaffApp';
import { getStaffToken } from './staff/staffApi';

function NoAccess() {
  return (
    <div className="content">
      <div className="card" style={{ maxWidth: 520, margin: '40px auto' }}>
        <div className="empty">
          <div className="e-t">No access</div>
          <div className="small">You don't have permission for this section. Ask an administrator if you need it.</div>
          <div className="mt"><a className="btn soft sm" href="/">Go to dashboard</a></div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { user, ready, isAdmin, can } = useApp();
  const loc = useLocation();

  // public client timer view — no login required
  if (loc.pathname.startsWith('/client/'))
    return (
      <Routes>
        <Route path="/client/:token" element={<ConsultDisplay />} />
      </Routes>
    );

  // staff attendance app — its own phone + PIN login, separate from the admin portal
  if (loc.pathname.startsWith('/app') || (!user && getStaffToken() && loc.pathname === '/')) return <StaffApp />;

  if (!ready) return <Loader />;
  if (!user) return <Login />;

  // gate a route element by permission
  const g = (perm, el) => (!perm || can(perm) ? el : <NoAccess />);
  // users without financial overview access land on their own first section
  const LANDINGS = [['telecalling', '/telecalling'], ['invoices', '/invoices'], ['jobcards', '/job-cards'], ['timefee', '/consultations'], ['purchases', '/purchases'], ['inventory', '/items'], ['staff', '/staff'], ['payroll', '/payroll'], ['parties', '/parties']];
  const landing = (LANDINGS.find(([perm]) => can(perm)) || [null, '/settings'])[1];
  const home = can('dash_home') ? <Dashboard /> : <Navigate to={landing} replace />;

  return (
    <Routes>
      <Route path="print/invoice/:id" element={g('invoices', <PrintPage kind="invoice" />)} />
      <Route path="print/job-card/:id" element={g('jobcards', <PrintPage kind="job-card" />)} />
      <Route path="print/gst" element={g('gst', <GstPrint />)} />
      <Route path="print/quote/:id" element={g('quotes', <PrintPage kind="quote" />)} />
      <Route path="print/doc/:id" element={g('invoices', <PrintPage kind="doc" />)} />
      <Route path="print/table" element={<PrintTable />} />
      <Route path="print/party-history" element={<PartyStatement />} />
      <Route path="print/salary-slip" element={<PrintSalarySlip />} />
      <Route path="print/letter/:id" element={g('staff', <PrintLetter />)} />
      <Route element={<Layout />}>
        <Route index element={home} />
        <Route path="transactions" element={g('entries', <Transactions />)} />
        <Route path="transactions/import" element={g('entries', <ImportTransactions />)} />
        <Route path="transactions/new" element={g('entries', <TransactionForm />)} />
        <Route path="transactions/:id" element={g('entries', <TransactionForm />)} />
        <Route path="reminders" element={g('reminders', <Reminders />)} />
        <Route path="loans" element={g('loans', <Loans />)} />
        <Route path="loans/new" element={g('loans', <LoanForm />)} />
        <Route path="loans/:id" element={g('loans', <LoanDetail />)} />
        <Route path="loans/:id/edit" element={g('loans', <LoanForm />)} />
        <Route path="projects" element={g('projects', <Projects />)} />
        <Route path="projects/:id" element={g('projects', <ProjectDetail />)} />
        <Route path="parties" element={g('parties', <Parties />)} />
        <Route path="categories" element={g('categories', <Categories />)} />
        <Route path="reports" element={g('reports', <Reports />)} />
        <Route path="w1-dashboard" element={g('dash_w1', <W1Dashboard />)} />
        <Route path="gst" element={g('gst', <GstReport />)} />
        <Route path="users" element={g('users', <Users />)} />
        <Route path="settings" element={<Settings />} />
        <Route path="services" element={<Services />} />
        <Route path="job-cards" element={g('jobcards', <JobCards />)} />
        <Route path="job-cards/new" element={g('jobcards', <JobCardForm />)} />
        <Route path="job-cards/:id" element={g('jobcards', <JobCardDetail />)} />
        <Route path="job-cards/:id/edit" element={g('jobcards', <JobCardForm />)} />
        <Route path="consultations" element={g('timefee', <Consultations />)} />
        <Route path="consultations/:id" element={g('timefee', <ConsultSession />)} />
        <Route path="invoices" element={g('invoices', <Invoices />)} />
        <Route path="invoices/new" element={g('invoices', <InvoiceForm />)} />
        <Route path="invoices/:id" element={g('invoices', <InvoiceDetail />)} />
        <Route path="invoices/:id/edit" element={g('invoices', <InvoiceForm />)} />
        <Route path="items" element={g('inventory', <Inventory />)} />
        <Route path="items/:id" element={g('inventory', <ItemDetail />)} />
        <Route path="purchases" element={g('purchases', <Purchases />)} />
        <Route path="purchases/new" element={g('purchases', <PurchaseForm />)} />
        <Route path="purchases/:id" element={g('purchases', <PurchaseDetail />)} />
        <Route path="purchases/:id/edit" element={g('purchases', <PurchaseForm />)} />
        <Route path="receivables" element={g('receivables', <Receivables />)} />
        <Route path="staff" element={g('staff', <Staff />)} />
        <Route path="staff/:id" element={g('staff', <StaffDetail />)} />
        <Route path="staff/:id/salary" element={g('payroll', <StaffSalaryPage />)} />
        <Route path="attendance" element={g('staff', <Attendance />)} />
        <Route path="leave" element={g('staff', <LeaveRequests />)} />
        <Route path="team-locations" element={g('staff', <StaffLocations />)} />
        <Route path="letters" element={g('staff', <Letters />)} />
        <Route path="letters/new" element={g('staff', <LetterForm />)} />
        <Route path="locker" element={g('locker', <Locker />)} />
        <Route path="opening" element={g('balances', <OpeningBalances />)} />
        <Route path="liabilities" element={g('balances', <Liabilities />)} />
        <Route path="cashflow" element={g('cashflow', <CashFlow />)} />
        <Route path="telecalling" element={g('telecalling', <Telecalling />)} />
        <Route path="telecalling/leads/:id" element={g('telecalling', <TelecallLead />)} />
        <Route path="assets" element={g('assets', <Assets />)} />
        <Route path="capital" element={g('capital', <Capital />)} />
        <Route path="shareholders" element={g('shareholders', <Shareholders />)} />
        <Route path="shareholders/:id" element={g('shareholders', <ShareholderDetail />)} />
        <Route path="reconcile" element={g('reconcile', <Reconcile />)} />
        <Route path="payroll" element={g('payroll', <Payroll />)} />
        <Route path="quotes" element={g('quotes', <Quotes />)} />
        <Route path="quotes/new" element={g('quotes', <QuoteForm />)} />
        <Route path="quotes/:id" element={g('quotes', <QuoteDetail />)} />
        <Route path="quotes/:id/edit" element={g('quotes', <QuoteForm />)} />
        <Route path="docmaker" element={g('invoices', <DocMakerList />)} />
        <Route path="docmaker/:id" element={g('invoices', <DocMakerEditor />)} />
        <Route path="menu" element={<Navigate to="/settings" replace />} />
        <Route path="more" element={<Navigate to="/settings" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
