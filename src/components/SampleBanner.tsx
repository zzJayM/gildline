export function SampleBanner({ sampleData }: { sampleData: boolean }) {
  if (!sampleData) return null;
  return (
    <p className="banner">
      This workshop is filled with sample data for Marrow &amp; Co. Add your own work or import events from Intake. Changes stay after a reload.
    </p>
  );
}
