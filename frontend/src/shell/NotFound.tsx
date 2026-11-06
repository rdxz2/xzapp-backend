import { Button, Layout, Result } from 'antd';
import { useNavigate } from 'react-router';

const { Content } = Layout;

export function NotFound() {
  const navigate = useNavigate();
  return (
    <Content style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
      <Result
        status="404"
        title="404"
        subTitle="This page doesn't exist."
        extra={
          <Button type="primary" onClick={() => navigate('/')}>
            Back home
          </Button>
        }
      />
    </Content>
  );
}
