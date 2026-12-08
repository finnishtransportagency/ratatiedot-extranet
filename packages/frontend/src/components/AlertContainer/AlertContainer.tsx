import styled from '@emotion/styled';
import Alert from '@mui/material/Alert';

interface AlertContainerProps {
  message?: string;
  severity?: 'error' | 'warning' | 'info' | 'success';
}

export const AlertContainer = ({ message, severity }: AlertContainerProps) => {
  return (
    <AlertWrapper>
      <Alert severity={severity} sx={{ mb: 1 }}>
        <div>{message}</div>
      </Alert>
    </AlertWrapper>
  );
};

const AlertWrapper = styled('div')({
  display: 'flex',
  flexDirection: 'column',
  margin: '16px 32px',
});
