// Adapted from Tremor Calendar v1.0.0 and Date Picker v2.0.0 (Apache-2.0).
// Modified for react-day-picker v10, project tokens, and localized captions.
import { enUS, th } from 'react-day-picker/locale';

import { useLanguage } from '@/i18n/useLanguage';
import { Calendar, type CalendarProps } from './calendar';

export function TremorCalendar(props: CalendarProps) {
  const { language } = useLanguage();
  return (
    <Calendar
      locale={language === 'th' ? th : enUS}
      weekStartsOn={1}
      {...props}
    />
  );
}
