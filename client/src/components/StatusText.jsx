const STATUS_STYLES = {
  Available: 'text-[#15803D]',
  Occupied: 'text-[#B45309]',
  Reserved: 'text-[#4338CA]',
  Pending: 'text-[#4338CA]',
  New: 'text-[#4338CA]',
  'Order Received': 'text-[#4338CA]',
  Preparing: 'text-[#B45309]',
  Ready: 'text-[#15803D]',
  Served: 'text-[#334155]',
  Completed: 'text-[#52525B]',
  Paid: 'text-[#15803D]',
};

export default function StatusText({ status, label, className = '' }) {
  const display = label || status;
  const color = STATUS_STYLES[display] || STATUS_STYLES[status] || 'text-[#52525B]';
  return (
    <span className={`font-medium whitespace-nowrap ${color} ${className}`}>
      {display}
    </span>
  );
}
