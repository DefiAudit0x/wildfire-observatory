import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import MainContent from '../../src/components/layout/MainContent';
import type { Report } from '../../src/types';

vi.mock('../../src/components/InteractiveMap', () => ({ default: () => <div>Map</div> }));
vi.mock('../../src/components/EvacuationRadar', () => ({ default: () => null }));

it('round2 F026: a photo-rich feed mounts at most the selected report image', () => {
  const reports: Report[] = Array.from({ length: 150 }, (_, i) => ({ id: `r${i}`, lat: 36.8, lng: 7.5,
    locationName: `Place ${i}`, wilaya: 'El Tarf', description: 'Fire', severity: 'medium', status: 'pending',
    timestamp: new Date().toISOString(), consensusCount: 0, hasImage: true }));
  const props = { isArabic: false, lang: 'fr' as const, activeTab: 'map' as const, reports, satellites: [], wilayas: [], sosCalls: [],
    userLocation: null, mapClickedCoords: null, selectedReportId: null as string | null,
    privilegedTabVisible: false, rosterVisible: false, syncState: 'live' as const,
    reportsHealth: { lastSuccess: Date.now(), lastAttemptOk: true }, onMapClick: vi.fn(), onConfirmReport: vi.fn(async () => true),
    onCreateReport: vi.fn(async () => undefined), onSelectReport: vi.fn(), onNavigate: vi.fn(), onTriggerSOS: vi.fn(), onRefresh: vi.fn(), onClearMapPin: vi.fn() };
  const { rerender } = render(<MainContent {...props} />);
  expect(screen.queryAllByRole('img')).toHaveLength(0);
  rerender(<MainContent {...props} selectedReportId="r149" />);
  expect(screen.getAllByRole('img')).toHaveLength(1);
  expect(screen.getByRole('img')).toHaveAttribute('src', '/api/reports/r149/image');
});
