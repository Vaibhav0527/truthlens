import { createSlice } from "@reduxjs/toolkit";

const userSlice = createSlice({
  name: "user",
  initialState: {
    userData: null,
    authChecked: false,
  },
  reducers: {
    setUserData: (state, action) => {
      state.userData = action.payload;
    },
    setAuthChecked: (state, action) => {
      state.authChecked = action.payload;
    },
    clearUserData: (state) => {
      state.userData = null;
      localStorage.removeItem("token");
    },
  },
});

export const { setUserData, setAuthChecked, clearUserData } = userSlice.actions;
export default userSlice.reducer;
