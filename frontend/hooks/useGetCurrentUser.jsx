import axios from "axios";
import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { setUserData, setAuthChecked } from "../redux/userSlice";
import { backendUrl } from "../src/config";

function useGetCurrentUser() {
  const dispatch = useDispatch();

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const token = localStorage.getItem("token");
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const { data } = await axios.get(`${backendUrl}/api/user/current`, {
          withCredentials: true,
          headers,
        });
        dispatch(setUserData(data?.user || data));
      } catch {
        localStorage.removeItem("token");
        dispatch(setUserData(null));
      } finally {
        dispatch(setAuthChecked(true));
      }
    };

    fetchUser();
  }, [dispatch]);
}

export default useGetCurrentUser;
