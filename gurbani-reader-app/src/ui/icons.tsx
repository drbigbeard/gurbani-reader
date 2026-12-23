// The few line icons the screens use, drawn in the app so no icon font is loaded.
const paths: Record<string, string> = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  forward: '<path d="M9 5l7 7-7 7"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  // The page moving down by itself: two arrowheads, one following the other.
  scroll: '<path d="M7 5.5l5 5 5-5M7 13l5 5 5-5"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  mark: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  star: '<path d="M12 4l2.5 5.2 5.5.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.5-.8z"/>',
  // A cog: a toothed wheel with a hub, so it is not taken for a sun.
  gear: '<circle cx="12" cy="12" r="2.6"/><path d="M10.3 3.5h3.4l.5 2.3 1.6.9 2.2-.8 1.7 3-1.7 1.5v1.9l1.7 1.5-1.7 3-2.2-.8-1.6.9-.5 2.3h-3.4l-.5-2.3-1.6-.9-2.2.8-1.7-3 1.7-1.5v-1.9L4.3 8.9l1.7-3 2.2.8 1.6-.9z"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  edit: '<path d="M5 19l1-4L16.5 4.5l3 3L9 18z"/>',
  note: '<path d="M5 4h14v12l-4 4H5zM15 20v-4h4"/>',
  copy: '<rect x="8" y="8" width="11" height="12" rx="1.5"/><path d="M5 16V5h10"/>',
  open: '<path d="M14 5h5v5M19 5l-8 8M11 6H5v13h13v-6"/>',
};

export function Icon({ name, size = 20 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: paths[name] ?? '' }}
    />
  );
}
