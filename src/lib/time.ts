export function timeAgo(ts?: number) {
  if (!ts) return "Chưa mở lần nào";
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return "Mở vừa xong";
  if (s < 3600) return `Mở ${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `Mở ${Math.floor(s / 3600)} giờ trước`;
  return `Mở ${Math.floor(s / 86400)} ngày trước`;
}
