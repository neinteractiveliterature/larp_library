import { directUpload } from '@ballast-js/attachments/client';
import React, { useState, type JSX } from 'react';
import { LoadingIndicator } from '@neinteractiveliterature/litform';
import { useRevalidator } from 'react-router';
import { generateProjectUploadActionPath } from '~/lib/URLGenerators';

export type S3UploadProps = { project: Parameters<typeof generateProjectUploadActionPath>[0] };

/** Tells the server a file's bytes have reached storage, so it's added to the project */
async function completeUpload(path: string, blobId: number) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ intent: 'complete', blobId }),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}));
    const errors: unknown = failure.errors;
    throw new Error(Array.isArray(errors) ? errors.join('; ') : `The server refused the upload (${response.status})`);
  }
}

function S3Upload({ project }: S3UploadProps): JSX.Element {
  const uploadPath = generateProjectUploadActionPath(project);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string>();
  const [progressPercent, setProgressPercent] = useState(0);
  const [error, setError] = useState<string>();
  const { revalidate } = useRevalidator();

  /** Uploads one file: ask where to send it, send it, and tell the server it's there */
  const uploadFile = async (file: File) => {
    setMessage(`Uploading ${file.name}...`);
    setProgressPercent(0);

    const blobId = await directUpload(file, {
      endpoint: uploadPath,
      onProgress: (fraction) => setProgressPercent(Math.round(fraction * 100)),
    });
    await completeUpload(uploadPath, blobId);

    // the file isn't a form submission (its bytes went straight to storage), so tell the page to reload its project to
    // show it
    await revalidate();
  };

  const uploadFiles = async (files: File[]) => {
    setUploading(true);
    setError(undefined);
    try {
      for (const file of files) {
        await uploadFile(file);
      }
      setMessage(undefined);
    } catch (uploadError) {
      console.error(uploadError);
      setError(uploadError instanceof Error ? uploadError.message : String(uploadError));
    } finally {
      setUploading(false);
    }
  };

  const fileChanged = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      void uploadFiles(files);
    }
  };

  return (
    <div className="card bg-light">
      <div className="card-body">
        <label className="form-label" htmlFor="file">
          Upload files
        </label>
        <input type="file" id="file" className="form-control" multiple onChange={fileChanged} disabled={uploading} />

        <div style={{ marginTop: '10px', marginBottom: '10px' }}>
          {error && <div className="text-danger">{error}</div>}
          {message}
          {uploading && <LoadingIndicator size={9} />}
          {(uploading || error) && (
            <div className="progress">
              {' '}
              <div
                className={
                  error
                    ? 'progress-bar progress-bar-danger'
                    : 'progress-bar progress-bar-striped progress-bar-animated active'
                }
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                style={{ width: `${progressPercent}%` }}
              >
                <span className="sr-only">{progressPercent}% Complete</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default S3Upload;
