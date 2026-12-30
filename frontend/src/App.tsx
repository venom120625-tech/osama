import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { MainLayout } from './components/layout/MainLayout';
import { ScreeningLayout } from './components/layout/ScreeningLayout';
import { RequireAuth } from './components/RequireAuth';
import { UploadResumePage } from './pages/UploadResumePage';
import { ResumeAnalysisPage } from './pages/ResumeAnalysisPage';
import { CandidateRankingPage } from './pages/CandidateRankingPage';
import { EvaluationPage } from './pages/EvaluationPage';
import { SettingsPage } from './pages/SettingsPage';
import { HiringDashboardPage } from './pages/HiringDashboardPage';
import { JobsPage } from './pages/JobsPage';
import { AdvertisementsPage } from './pages/AdvertisementsPage';
import { CvUploadPage } from './pages/CvUploadPage';
import { CandidatesPage } from './pages/CandidatesPage';
import { ShortlistPage } from './pages/ShortlistPage';
import { LoginPage, StaffLoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { UsersPage } from './pages/UsersPage';
import { AccountPage } from './pages/AccountPage';
import { AssistantPage } from './pages/AssistantPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { CommunicationPage } from './pages/CommunicationPage';
import { CandidateLayout, MessagesPage, MyApplicationsPage, OpenJobsPage } from './pages/candidate/CandidatePortal';
import { ProfilePage } from './pages/candidate/ProfilePage';
import { AuthProvider, homeFor, STAFF_LOGIN, STAFF_ROLES, useAuth } from './lib/auth';

const Fallback: React.FC = () => {
  const { user } = useAuth();
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />;
};

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path={STAFF_LOGIN} element={<StaffLoginPage />} />
          <Route path="/admin" element={<Navigate to={STAFF_LOGIN} replace />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />

          {/* Candidate portal */}
          <Route path="/portal" element={<RequireAuth roles={['candidate']}><CandidateLayout /></RequireAuth>}>
            <Route index element={<OpenJobsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="applications" element={<MyApplicationsPage />} />
            <Route path="messages" element={<MessagesPage />} />
            <Route path="account" element={<AccountPage />} />
          </Route>

          {/* HR, Admin and Executive Director workspace */}
          <Route path="/" element={<RequireAuth roles={STAFF_ROLES}><MainLayout /></RequireAuth>}>
            <Route index element={<Navigate to="/hiring" replace />} />
            {/* one "CV Screening" sidebar entry; its tabs keep their own URLs */}
            <Route element={<ScreeningLayout />}>
              <Route path="cv-upload" element={<CvUploadPage />} />
              <Route path="ranking" element={<CandidateRankingPage />} />
            </Route>
            {/* not in the menu; still opened from the Dashboard and the ranking's "Analysis" links */}
            <Route path="upload" element={<UploadResumePage />} />
            <Route path="analysis" element={<ResumeAnalysisPage />} />
            <Route path="analysis/:id" element={<ResumeAnalysisPage />} />
            <Route path="evaluation" element={<EvaluationPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="hiring" element={<HiringDashboardPage />} />
            <Route path="jobs" element={<JobsPage />} />
            <Route path="advertisements" element={<AdvertisementsPage />} />
            <Route path="job-setup" element={<Navigate to="/advertisements" replace />} />
            <Route path="candidates" element={<CandidatesPage />} />
            <Route path="shortlist" element={<ShortlistPage />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="applications" element={<ApplicationsPage />} />
            <Route path="communication" element={<CommunicationPage />} />
            <Route path="users" element={<RequireAuth roles={['admin']}><UsersPage /></RequireAuth>} />
          </Route>

          <Route path="*" element={<Fallback />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;
