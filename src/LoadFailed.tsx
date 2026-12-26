export default function LoadFailed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="load-failed">
      <p role="alert">{message}</p>
      <button type="button" className="button button-primary" onClick={retry}>
        Retry
      </button>
    </div>
  );
}
