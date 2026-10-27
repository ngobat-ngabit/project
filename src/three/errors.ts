import type { ViewerErrorInfo } from '../types/viewer'

export class ViewerError extends Error {
  readonly info: ViewerErrorInfo

  constructor(info: ViewerErrorInfo) {
    super(info.detail)
    this.name = 'ViewerError'
    this.info = info
  }
}

export function getViewerErrorInfo(error: unknown): ViewerErrorInfo {
  if (error instanceof ViewerError) {
    return error.info
  }

  return {
    code: 'unknown',
    title: 'The 3D viewer could not start',
    detail:
      error instanceof Error
        ? error.message
        : 'An unexpected error occurred while starting the viewer.',
  }
}
